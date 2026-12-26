import type { Arena } from './arena'
import { dying } from './damage'
import {
  hasRepair,
  keywords,
  other,
  triggerNames,
  type Action,
  type Card,
  type Hit,
  type NumberRef,
  type Reference,
  type ResolvedAction,
  type Side,
  type Skill,
  type Totals,
  type Unit,
  type Pending,
} from './model'

export type Subject = Unit | Card
type HistoryRef = Extract<NumberRef, { period: string }>
type Filter = HistoryRef['filter']
export function definitionOf(s: Subject) {
  return 'def' in s ? s.def : s
}
export function keywordList(s: Subject) {
  const card = definitionOf(s)
  const result = new Set<string>(s.keywords)
  for (const e of card.effects ?? []) {
    if (e.kind === 'aura') result.add('光环')
    else if (e.on === 'SELF_DEATH') result.add('亡语')
    else if (e.on === 'SELF_ENTER') result.add('战吼')
    else if (e.on in triggerNames) result.add(triggerNames[e.on as Skill])
  }
  if (hasRepair(card)) result.add('修理')
  return [...result]
}
function accepts(s: Subject, filter?: Filter) {
  if (!filter) return true
  return filter.by === '种族'
    ? definitionOf(s).tribe === filter.value
    : keywordList(s).includes(filter.value)
}
function measure(s: Subject, metric: HistoryRef['metric'], before?: number) {
  switch (metric) {
    case '数量':
      return 1
    case '攻击力':
      return s.attack
    case '生命值':
      return before ?? ('hp' in s ? Math.max(0, s.hp) : s.health)
    case '生命上限':
      return 'maxHp' in s ? s.maxHp : s.health
  }
}

// Register all counters in the pool at battle start, even for cards acquired later.
// A replay receives the previous totals, never a live handle to the run.
export class BattleHistory {
  private counters = new Map<string, { spec: HistoryRef; player: number; enemy: number }>()
  private lethalHit = new WeakMap<Unit | Pending, Hit>()
  constructor(cards: Card[], prior: Totals = {}) {
    const register = (value: unknown) => {
      if (!value || typeof value !== 'object' || !('period' in value)) return
      const spec = value as HistoryRef
      if (this.counters.has(spec.ref)) return
      this.counters.set(spec.ref, {
        spec,
        player: spec.period === '本局' ? (prior[spec.ref] ?? 0) : 0,
        enemy: 0,
      })
    }
    for (const card of cards)
      for (const effect of card.effects ?? []) {
        if (effect.kind !== 'trigger') continue
        register(effect.when?.value)
        for (const action of effect.actions) Object.values(action).forEach(register)
      }
  }
  get(spec: HistoryRef, side: Side) {
    return this.counters.get(spec.ref)?.[side] ?? 0
  }
  record(scope: HistoryRef['scope'], side: Side, s: Subject, before?: number) {
    for (const counter of this.counters.values()) {
      const { spec } = counter
      if (spec.scope === scope && accepts(s, spec.filter))
        counter[side] += measure(s, spec.metric, before)
    }
  }
  hit(m: Unit, hits: Hit[]) {
    for (const h of hits) {
      const target = h.kind === '渗透' ? m.pending : m
      if (target && h.before > 0 && (h.after <= 0 || h.poison) && !this.lethalHit.has(target))
        this.lethalHit.set(target, h)
    }
  }
  death(m: Unit) {
    const hit = this.lethalHit.get(m)
    this.record('友方死亡', m.side, m, hit?.before)
    this.record('敌方死亡', other(m.side), m, hit?.before)
    if (hit?.poison) this.record('敌方中毒死亡', other(m.side), m, hit.before)
  }
  finalHit(m: Unit) {
    return this.lethalHit.get(m)
  }
  state() {
    return [...this.counters.values()].map(({ player, enemy }) => [player, enemy])
  }
  carryPending(m: Unit, pending: Pending) {
    const hit = this.lethalHit.get(pending)
    if (hit) this.lethalHit.set(m, hit)
  }
  finish() {
    const entries = [...this.counters.values()].filter((c) => c.spec.period === '本局')
    return entries.length
      ? { totals: Object.fromEntries(entries.map((c) => [c.spec.ref, c.player])) }
      : {}
  }
}

export interface Context {
  arena: Arena
  source: Unit
  target?: Subject
  subject?: Subject
  hit?: Hit
}
function subjects(
  { arena: a, source: m, target, subject }: Context,
  scope: Extract<Reference, { metric: '关键词' }>['scope'],
): Subject[] {
  const order = a.order[m.side]
  switch (scope) {
    case '自身':
      return [m]
    case '效果目标':
      return target ? [target] : []
    case '触发随从':
      return subject ? [subject] : []
    case '上一个傀儡':
    case '下一个傀儡': {
      const card =
        m.orderIndex === null ? undefined : order[m.orderIndex + (scope === '上一个傀儡' ? -1 : 1)]
      return card ? [card] : []
    }
    case '友方编排':
      return order
    case '敌方编排':
      return a.order[other(m.side)]
    case '全部友方':
    case '其他友方':
    case '全部敌方':
      return a.rows[scope === '全部敌方' ? other(m.side) : m.side].filter(
        (t) => !dying(t) && (scope !== '其他友方' || t !== m),
      )
  }
}
export function resolveText(ctx: Context, ref: Exclude<Reference, NumberRef>) {
  const result = new Set<string>()
  for (const s of subjects(ctx, ref.scope)) {
    if (!accepts(s, ref.filter)) continue
    if (ref.metric === '关键词') keywordList(s).forEach((k) => result.add(k))
    else {
      const tribe = definitionOf(s).tribe
      if (tribe) result.add(tribe)
    }
  }
  return [...result]
}

export function resolveNumber(ctx: Context, ref: number | NumberRef) {
  if (typeof ref === 'number') return ref
  let n: number
  if ('period' in ref) n = ctx.arena.history.get(ref, ctx.source.side)
  else if (ref.scope === '本次伤害') {
    if (!ctx.hit) return
    n = ref.metric === '实际伤害' ? ctx.hit.actual : ctx.hit.overkill
  } else {
    const list = subjects(ctx, ref.scope).filter((s) => accepts(s, ref.filter))
    if (
      !list.length &&
      ['上一个傀儡', '下一个傀儡', '效果目标', '触发随从'].includes(ref.scope) &&
      ref.metric !== '数量'
    )
      return
    n = list.reduce((sum, s) => sum + measure(s, ref.metric), 0)
  }
  return Math.min(1000000, Math.max(-1000000, n * ref.factor + ref.offset))
}

export function resolveAction(ctx: Context, action: Action): ResolvedAction[] {
  switch (action.op) {
    case 'ADD_STATS': {
      const attack = resolveNumber(ctx, action.attack),
        health = resolveNumber(ctx, action.health)
      return attack === undefined || health === undefined ? [] : [{ ...action, attack, health }]
    }
    case 'MULTIPLY_STATS': {
      const factor = resolveNumber(ctx, action.factor)
      return factor === undefined || factor < 1 ? [] : [{ ...action, factor }]
    }
    case 'DAMAGE': {
      const amount = resolveNumber(ctx, action.amount)
      return amount === undefined || amount < 0 ? [] : [{ ...action, amount }]
    }
    case 'GRANT': {
      if (typeof action.keyword === 'string') return [{ ...action, keyword: action.keyword }]
      const values = resolveText(ctx, action.keyword)
      return keywords.filter((k) => values.includes(k)).map((keyword) => ({ ...action, keyword }))
    }
    default:
      return [action]
  }
}
