import {
  boardTriggerNames,
  label,
  other,
  triggerNames,
  type AuraKeyword,
  type BoardTrigger,
  type Flow,
  type Gain,
  type Hit,
  type ResolvedAction,
  type Side,
  type Skill,
  type Trigger,
  type Unit,
} from './model'
import { resolveAction, type Subject } from './references'
import { satisfied, conditionText } from './conditions'
import { refresh, dying } from './damage'
import { applyGain, stats } from './gains'
import type { Arena } from './arena'

type Aim = Exclude<ResolvedAction, { op: 'SUMMON' }>['target']
function randomTarget(a: Arena, side: Side): Unit[] {
  const list = a.rows[side]
  return list.length ? [list[a.draw(list.length)]] : []
}
type OrderAim = 'PREVIOUS_IN_ORDER' | 'NEXT_IN_ORDER'
const selectors: Record<Exclude<Aim, OrderAim>, (m: Unit, a: Arena) => Unit[]> = {
  SELF: (m) => [m],
  ADJACENT_ALLIES: (m, a) =>
    a.rows[m.side].filter((_, i, all) => Math.abs(i - all.indexOf(m)) === 1),
  ALL_ALLIES: (m, a) => [...a.rows[m.side]],
  OTHER_ALLIES: (m, a) => a.rows[m.side].filter((x) => x !== m),
  ALL_ENEMIES: (m, a) => [...a.rows[other(m.side)]],
  RANDOM_ENEMY: (m, a) => randomTarget(a, other(m.side)),
  RANDOM_ALLY: (m, a) => randomTarget(a, m.side),
}
export function* refreshAuras(a: Arena, side: Side): Flow {
  const row = a.rows[side]
  const changes: { m: Unit; source: number; keyword: AuraKeyword; add: boolean }[] = []
  for (const m of row) {
    const before = m.auraGrants ?? []
    const after: { source: number; keyword: AuraKeyword }[] = []
    for (const x of selectors.ADJACENT_ALLIES(m, a)) {
      for (const e of x.def.effects ?? []) {
        if (e.kind === 'aura' && e.target === 'ADJACENT_ALLIES' && 'keyword' in e.grant) {
          const keyword: AuraKeyword = e.grant.keyword === 'POISONOUS' ? '剧毒' : e.grant.keyword
          if (!after.some((g) => g.source === x.instanceId && g.keyword === keyword))
            after.push({ source: x.instanceId, keyword })
        }
      }
    }
    m.auraGrants = after
    m.auras = [...new Set(after.map((g) => g.source))]
    refresh(m)
    const keys = new Set([
      ...before.map((g) => g.source + ':' + g.keyword),
      ...after.map((g) => g.source + ':' + g.keyword),
    ])
    for (const key of keys) {
      const had = before.some((g) => g.source + ':' + g.keyword === key)
      const has = after.some((g) => g.source + ':' + g.keyword === key)
      if (has !== had) {
        const [source, keyword] = key.split(':')
        changes.push({ m, source: Number(source), keyword: keyword as AuraKeyword, add: has })
      }
    }
  }
  for (const { m, source, keyword, add } of changes)
    yield a.event(
      'AURA',
      label(m) + (add ? ' 获得' : ' 失去') + '来自 #' + source + ' 的' + keyword + '光环',
      m,
      {
        source,
        target: m.instanceId,
      },
    )
}
function triggerMultiplier(a: Arena, side: Side, on: Trigger) {
  if (on !== 'BATTLECRY' && on !== 'SELF_DEATH') return 1
  return a.rows[side].some(
    (u) =>
      !dying(u) &&
      u.def.effects?.some(
        (e) =>
          e.kind === 'aura' &&
          e.target === 'ALL_ALLIES' &&
          'double' in e.grant &&
          e.grant.double === on,
      ),
  )
    ? 2
    : 1
}

type BoardAction = Exclude<ResolvedAction, { op: 'RESTORE_DURABILITY' }>
type BoardOp = BoardAction['op']
type Handler<K extends BoardOp> = (
  a: Arena,
  m: Unit,
  t: Unit,
  action: Extract<BoardAction, { op: K }>,
) => Flow
function* gainEffect(a: Arena, m: Unit, t: Unit, gain: Gain): Flow {
  const partId = t.side === 'player' && t.orderIndex !== null ? t.partId : undefined
  const permanent = gain.duration === 'PERMANENT' && partId ? { partId, gain } : undefined
  const alive = a.rows[t.side].includes(t) && !dying(t)
  let message = label(t)
  if (gain.op === 'GRANT') {
    if (!t.own.includes(gain.keyword)) t.own.push(gain.keyword)
    refresh(t)
    message += ' 获得' + gain.keyword
  } else if (alive) {
    const { attack, health } = stats(t.attack, t.hp, gain)
    t.maxHp = stats(t.attack, t.maxHp, gain).health
    t.attack = attack
    t.hp = health
    message += ' 身材变为 ' + t.attack + '/' + t.hp
  } else if (!permanent) return
  else message += ' 战后更新身材'
  yield a.event('EFFECT', message + (permanent ? '（永久）' : ''), m, {
    target: t.instanceId,
    ...(permanent ? { permanent } : {}),
  })
}
const handlers: { [K in BoardOp]: Handler<K> } = {
  *SUMMON(a, m, _, action) {
    yield* a.spawn(
      a.catalog.get(action.cardId)!,
      m.side,
      null,
      a.rows[m.side].includes(m) ? '效果召唤' : '亡语召唤',
      m,
    )
  },
  ADD_STATS: gainEffect,
  MULTIPLY_STATS: gainEffect,
  GRANT: gainEffect,
  *DAMAGE(a, m, t, action) {
    yield* a.damage(m, t, action.amount)
  },
}
function execute<K extends BoardOp>(
  a: Arena,
  m: Unit,
  t: Unit,
  action: Extract<BoardAction, { op: K }>,
) {
  const handler: Handler<K> = handlers[action.op as K]
  return handler(a, m, t, action)
}
function* repair(a: Arena, source: Unit, side: Side, index: number | null): Flow {
  const card = index === null ? undefined : a.order[side][index]
  if (side !== 'player' || index === null || !card) {
    yield a.event('EFFECT', label(source) + ' 无可恢复耐久度的部件', source)
    return
  }
  const name = '编排第 ' + (index + 1) + ' 位 ' + card.name
  const before = a.durability?.[index]
  if (!card.partId || before === undefined || !a.durability) {
    yield a.event('EFFECT', name + ' 本场不计出战次数，跳过恢复耐久度', source)
    return
  }
  if (before >= 2) {
    yield a.event('EFFECT', name + ' 耐久度已满', source)
    return
  }
  const after = ++a.durability[index]
  yield a.event('EFFECT', name + ' 恢复 1 点耐久度（' + before + ' → ' + after + '）', source, {
    repair: { partId: card.partId, before, after },
  })
}

function* onOrder(
  a: Arena,
  m: Unit,
  action: Exclude<ResolvedAction, { op: 'SUMMON' }>,
  index: number,
): Flow {
  const card = a.order[m.side][index]
  if (!card) {
    yield a.event('EFFECT', label(m) + ' 无合法目标', m)
    return
  }
  if (action.op === 'RESTORE_DURABILITY') return yield* repair(a, m, m.side, index)
  const live = a.rows[m.side].filter((t) => t.orderIndex === index && !dying(t))
  if (action.op === 'DAMAGE') {
    if (!live.length) yield a.event('EFFECT', card.name + ' 不在场，无法造成伤害', m)
    for (const t of live) yield* a.damage(m, t, action.amount)
    return
  }
  // Affect every instance of this slot, but credit the underlying part just once.
  const updated = applyGain(card, action)
  a.order[m.side][index] = updated
  const temporary = { ...action, duration: 'BATTLE' as const }
  for (const t of live) yield* gainEffect(a, m, t, temporary)
  const permanent =
    action.duration === 'PERMANENT' && m.side === 'player' && card.partId
      ? { partId: card.partId, gain: action }
      : undefined
  const change =
    action.op === 'GRANT'
      ? '获得' + action.keyword
      : '身材变为 ' + updated.attack + '/' + updated.health
  yield a.event(
    'EFFECT',
    '编排第 ' + (index + 1) + ' 位 ' + card.name + ' ' + change + (permanent ? '（永久）' : ''),
    m,
    { cardId: card.cardId, ...(permanent ? { permanent } : {}) },
  )
}

export function* trigger(
  a: Arena,
  m: Unit,
  on: Trigger,
  hit?: Hit,
  subject?: Subject,
): Flow {
  if (on === 'SELF_DEATH') hit = a.history.finalHit(m)
  const ctx = { arena: a, source: m, hit, subject }
  const unavailable = () => a.event('EFFECT', label(m) + ' 引用为空或数值不适用，跳过动作', m)
  if (on === 'FRENZY') {
    if (m.frenzyUsed || !m.abilities?.includes(on)) return
    // Spend the opportunity before any action can cause another damage event.
    m.frenzyUsed = true
  }
  const times = triggerMultiplier(a, m.side, on)
  const triggerLabel =
    on in triggerNames
      ? triggerNames[on as Skill]
      : on in boardTriggerNames
        ? boardTriggerNames[on as BoardTrigger]
        : undefined
  for (let pass = 0; pass < times; pass++) {
    if (pass > 0 && on === 'BATTLECRY' && (!a.rows[m.side].includes(m) || dying(m))) break
    for (const effect of m.def.effects ?? []) {
      if (effect.kind !== 'trigger') continue
      const legacy = on === 'BATTLECRY' && effect.on === 'SELF_ENTER'
      if (!legacy && effect.on !== on) continue
      if (effect.when) {
        const matched = satisfied(a, m, effect.when, hit, subject)
        yield a.event(
          'CONDITION',
          label(m) + ' 检查' + conditionText(effect.when) + (matched ? '，满足' : '，不满足'),
          m,
          { matched },
        )
        if (!matched) continue
      }
      if (!legacy && triggerLabel)
        yield a.event('TRIGGER', label(m) + ' 触发' + triggerLabel, m, {
          trigger: on as Skill | BoardTrigger,
        })
      for (const action of effect.actions) {
        if (action.op === 'SUMMON') {
          yield* execute(a, m, m, action)
          continue
        }
        const aim = action.target
        if (aim === 'PREVIOUS_IN_ORDER' || aim === 'NEXT_IN_ORDER') {
          const index =
            m.orderIndex === null ? -1 : m.orderIndex + (aim === 'PREVIOUS_IN_ORDER' ? -1 : 1)
          const target = a.order[m.side][index]
          const resolved = resolveAction({ ...ctx, target }, action)
          if (!resolved.length) yield unavailable()
          for (const op of resolved) if (op.op !== 'SUMMON') yield* onOrder(a, m, op, index)
          continue
        }
        const targets = selectors[aim](m, a)
        if (!targets.length) {
          yield a.event('EFFECT', label(m) + ' 无合法目标', m)
          continue
        }
        if (action.op === 'RESTORE_DURABILITY') {
          for (const index of new Set(targets.map((t) => t.orderIndex)))
            yield* repair(a, m, targets[0].side, index)
          continue
        }
        // Resolve the whole group before the first gain or damage can alter the source.
        const group = targets.map((target) => ({
          target,
          ops: resolveAction({ ...ctx, target }, action),
        }))
        for (const { target, ops } of group) {
          if (!ops.length) yield unavailable()
          for (const op of ops) if (op.op !== 'RESTORE_DURABILITY') yield* execute(a, m, target, op)
        }
      }
    }
  }
}
