import {
  type BoardTrigger,
  type Card,
  type Event,
  type Field,
  type Flow,
  type Hit,
  type Input,
  type Kind,
  type Result,
  type Side,
  type Unit,
  abilities,
  view,
  label,
  other,
} from './model'
import { deal, dying } from './damage'
import { trigger, refreshAuras } from './effects'
import { BattleHistory, type Subject } from './references'

const sideName = { enemy: '敌方', player: '己方' }
export class Arena {
  readonly rows: Field<Unit> = { player: [], enemy: [] }
  readonly order: Field<Card>
  readonly durability?: number[]
  readonly catalog: Map<string, Card>
  readonly history: BattleHistory
  private uid = 0
  private seq = 0
  private rng: number
  private targetStep = 0
  private secondSide?: Side
  private attacking?: Side
  // The gap just after the previous attacker. Do not wrap until the next attack:
  // units appended in the meantime may occupy that very gap.
  private cursor = { enemy: 0, player: 0 }
  private seen = new Set<string>()
  private deaths: Unit[] = []
  // Board-listener triggers snapshot living observers at the event moment,
  // and resolve one listener at a time after pending deaths/updates settle.
  private boardQueue: { listener: Unit; on: BoardTrigger; subject: Subject }[] = []
  constructor(readonly input: Input) {
    // Slot effects replace entries in this battle only, never the locked input.
    this.order = { player: input.player.slice(), enemy: input.enemy.slice() }
    this.durability = input.durability?.slice()
    this.catalog = new Map(input.cards?.map((c) => [c.cardId, c]))
    this.history = new BattleHistory(
      [...this.catalog.values(), ...input.player, ...input.enemy],
      input.totals,
    )
    this.rng = input.seed
  }
  draw(length: number) {
    this.rng = (Math.imul(this.rng, 1664525) + 1013904223) >>> 0
    return Math.floor((this.rng / 4294967296) * length)
  }
  event(type: Event['type'], message: string, m?: Unit, extra: Partial<Event> = {}): Event {
    const board = { player: this.rows.player.map(view), enemy: this.rows.enemy.map(view) }
    return {
      seq: ++this.seq,
      type,
      message,
      actor: m && view(m),
      source: m?.instanceId,
      board,
      ...extra,
    }
  }
  private queueBoard(side: Side, on: BoardTrigger, subject: Subject, exclude?: Unit) {
    for (const listener of this.rows[side]) {
      if (listener === exclude || dying(listener)) continue
      if (listener.def.effects?.some((e) => e.kind === 'trigger' && e.on === on))
        this.boardQueue.push({ listener, on, subject })
    }
  }
  *spawn(def: Card, side: Side, index: number | null, kind: Kind, from?: Unit): Flow {
    if (this.rows[side].length >= 3) {
      this.history.record('友方放不下', side, def)
      this.queueBoard(side, 'ALLY_BLOCKED', def)
      yield this.event('BLOCKED', kind + ' ' + def.name + ' 放不下', from, {
        cardId: def.cardId,
        kind,
        reason: '放不下',
      })
      return
    }
    const reborn = kind === '复生'
    const saved = kind === '傀儡更新' ? from?.pending : undefined
    const own = (def.keywords ?? []).filter(
      (k) => !((reborn && k === '复生') || (saved?.shieldLost && k === '圣盾')),
    )
    const m: Unit = {
      def,
      instanceId: ++this.uid,
      orderIndex: index,
      side,
      cardId: def.cardId,
      partId: def.partId,
      name: def.name + (reborn ? '′' : ''),
      attack: def.attack,
      hp: reborn ? 1 : (saved?.hp ?? def.health),
      maxHp: def.health,
      keywords: [...own],
      own,
      lethal: saved?.lethal ?? false,
      reborn,
      auras: [],
      art: def.art,
      origin: from?.instanceId,
      kind,
    }
    const enabled = abilities(def)
    if (enabled.length) m.abilities = enabled
    this.rows[side].push(m)
    if (saved) this.history.carryPending(m, saved)
    if (kind === '复生') this.history.record('友方复生', side, m)
    if (kind === '效果召唤' || kind === '亡语召唤') this.history.record('友方召唤', side, m)
    yield this.event(
      'ENTER',
      sideName[side] + ' ' + kind + ' ' + label(m) + ' 登场' + (dying(m) ? '，渗透致死' : ''),
      m,
      { source: from?.instanceId, target: m.instanceId, kind, cardId: m.cardId },
    )
    yield* refreshAuras(this, side)
    if (kind === '复生') this.queueBoard(side, 'ALLY_REBORN', m, m)
    if (kind === '效果召唤' || kind === '亡语召唤') this.queueBoard(side, 'ALLY_SUMMON', m, m)
    // A pre-killed unit still enters, occupies a slot and dies via the regular queue.
    if (dying(m)) {
      // Release the slot immediately, even if the parent still has deathrattles.
      // Its own chain runs behind already queued deaths, never inside the parent.
      yield* this.removeDead([side, other(side)], (unit) => unit === m)
    } else if (kind !== '开场') yield* trigger(this, m, 'BATTLECRY')
  }
  private *removeDead(sides: Side[], remove: (m: Unit) => boolean): Flow {
    const batch = sides.flatMap((side) =>
      this.rows[side].map((m, position) => ({ m, position })).filter(({ m }) => remove(m)),
    )
    if (!batch.length) return
    const dead = batch.map(({ m, position }) => ({ ...view(m), position }))
    for (const side of sides) {
      const row = this.rows[side]
      this.cursor[side] -= row.slice(0, this.cursor[side]).filter(remove).length
      this.rows[side] = row.filter((m) => !remove(m))
    }
    this.deaths.push(...batch.map(({ m }) => m))
    for (const { m } of batch) this.history.death(m)
    yield this.event('DEATH', dead.map(label).join('、') + ' 阵亡', batch[0].m, { dead })
    for (const side of sides) yield* refreshAuras(this, side)
    for (const { m } of batch) this.queueBoard(m.side, 'ALLY_DEATH', m, m)
  }
  *settle(first: Side): Flow {
    const sides = [first, other(first)]
    while (true) {
      yield* this.removeDead(sides, dying)
      const m = this.deaths.shift()
      if (m) {
        const next = m.orderIndex === null ? null : m.orderIndex + 1
        if (next !== null && this.order[m.side][next])
          yield* this.spawn(this.order[m.side][next], m.side, next, '傀儡更新', m)
        yield* trigger(this, m, 'SELF_DEATH')
        if (!m.reborn && m.keywords.includes('复生'))
          yield* this.spawn(m.def, m.side, m.orderIndex, '复生', m)
        continue
      }
      const item = this.boardQueue.shift()
      if (!item) return
      if (!this.rows[item.listener.side].includes(item.listener) || dying(item.listener)) continue
      yield* trigger(this, item.listener, item.on, undefined, item.subject)
    }
  }
  private *pending(hits: Hit[], units: Unit[]): Flow {
    for (const h of hits.filter((x) => x.kind === '渗透')) {
      const parent = units.find((x) => x.instanceId === h.target)!
      const source = units.find((x) => x.instanceId === h.source)!
      const next = this.input[parent.side][h.orderIndex!]
      const p = parent.pending!
      yield this.event(
        'PENDING',
        '渗透命中 ' +
          next.name +
          '（未登场）' +
          (h.blocked ? '，圣盾抵挡' : '，伤害 ' + h.damage) +
          (p.lethal || p.hp <= 0 ? '，登场即死' : ''),
        source,
        { hits: [h], target: parent.instanceId, cardId: next.cardId },
      )
    }
  }
  // Only a hit against an actual living unit qualifies. A PENDING hit has
  // no target instance yet and cannot credit a kill or spend Frenzy.
  private *afterHit(source: Unit, target: Unit, h: Hit): Flow {
    if (h.damage <= 0 || h.before <= 0) return
    if (h.after > 0 && !h.poison) {
      yield* trigger(this, target, 'FRENZY', h)
    } else if (this.attacking === source.side && source.side !== target.side && h.after <= 0) {
      yield* trigger(this, source, h.after === 0 ? 'HONORABLE_KILL' : 'OVERKILL', h)
    }
  }
  *damage(source: Unit, target: Unit, amount: number): Flow {
    if (dying(target)) return
    const hits = deal(source, target, amount, '效果', this.order[target.side])
    this.history.hit(target, hits)
    yield this.event(
      'DAMAGE',
      label(source) + ' 对 ' + label(target) + ' 造成 ' + hits[0].damage + ' 点伤害',
      source,
      { target: target.instanceId, hits: [hits[0]] },
    )
    yield* this.pending(hits, [source, target])
    yield* this.afterHit(source, target, hits[0])
  }
  *opening(): Flow {
    yield* this.spawn(this.input.player[0], 'player', 0, '开场')
    yield* this.spawn(this.input.enemy[0], 'enemy', 0, '开场')
    // Both opening slots are occupied before any entrance effects select a target.
    for (const m of [this.rows.enemy[0], this.rows.player[0]])
      if (!dying(m)) yield* trigger(this, m, 'BATTLECRY')
    yield* this.settle('enemy')
  }
  private attacker(side: Side) {
    const row = this.rows[side]
    for (let i = 0; i < row.length; i++) {
      const idx = (this.cursor[side] + i) % row.length
      if (row[idx].attack > 0) {
        this.cursor[side] = idx + 1
        return row[idx]
      }
    }
  }
  *turn(): Flow {
    // A phase locks exactly two opportunities. Losing or summoning a unit during
    // the first attack cannot take the other side's opportunity away.
    const side =
      this.secondSide ??
      (!this.input.legacyInitiative && this.rows.player.length > this.rows.enemy.length
        ? 'player'
        : 'enemy')
    const opp = other(side)
    this.secondSide = this.secondSide === undefined ? opp : undefined
    const a = this.attacker(side)
    if (!a) return
    this.attacking = side
    const row = this.rows[opp]
    const forced = side === 'enemy' ? this.input.targets?.[this.targetStep++] : undefined
    const d =
      forced !== undefined && row[forced]
        ? row[forced]
        : row[row.length === 1 ? 0 : this.draw(row.length)]
    // No triggered effect, death or state check may interleave the two hits.
    const forward = deal(a, d, a.attack, '攻击', this.order[opp])
    const back = deal(d, a, d.attack, '反击', this.order[side])
    this.history.hit(d, forward)
    this.history.hit(a, back)
    const hits = [forward[0], back[0]]
    const describe = (h: Hit) => (h.blocked ? '圣盾' : h.damage + (h.poison ?? ''))
    yield this.event(
      'ATTACK',
      label(a) + ' 攻击 ' + label(d) + ' ' + describe(hits[0]) + ' / 反击 ' + describe(hits[1]),
      a,
      { target: d.instanceId, hits },
    )
    yield* this.pending([...forward, ...back], [a, d])
    yield* this.afterHit(a, d, forward[0])
    yield* this.afterHit(d, a, back[0])
    yield* this.settle(side)
    this.attacking = undefined
    yield this.event('TURN', sideName[side] + '攻击结算完毕')
  }
  private outcome(): Result | undefined {
    const { player, enemy } = this.rows
    if (!player.length) return enemy.length ? 'LOSE' : 'MUTUAL'
    if (!enemy.length) return 'WIN'
    if (![...player, ...enemy].some((x) => x.attack > 0)) return 'STALEMATE'
  }
  *run(): Flow {
    yield* this.opening()
    while (true) {
      const result = this.outcome()
      if (result) {
        yield this.event(
          'END',
          {
            WIN: '己方胜利',
            LOSE: '己方战败',
            MUTUAL: '双方全灭',
            STALEMATE: '僵局',
            ABORT: '异常',
          }[result],
          undefined,
          { result, ...this.history.finish() },
        )
        return
      }
      const state = (row: Unit[]) =>
        row.map((m) => [
          m.cardId,
          m.orderIndex,
          m.attack,
          m.hp,
          m.maxHp,
          m.own,
          m.reborn,
          m.pending,
          m.frenzyUsed,
        ])
      const key = JSON.stringify([
        this.secondSide,
        this.cursor,
        this.rng,
        Math.min(this.targetStep, this.input.targets?.length ?? 0),
        state(this.rows.player),
        state(this.rows.enemy),
        this.history.state(),
      ])
      if (this.seen.has(key)) {
        yield this.abort('重复战场状态')
        return
      }
      this.seen.add(key)
      yield* this.turn()
    }
  }
  abort(reason: string) {
    return this.event('ABORT', '模拟中止 ' + reason, undefined, { result: 'ABORT', reason })
  }
}
