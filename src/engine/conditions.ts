import type { Arena } from './arena'
import { dying } from './damage'
import {
  conditionOps,
  conditionTargets,
  other,
  tribeNames,
  type Card,
  type Condition,
  type Unit,
  type Hit,
} from './model'
import { definitionOf, keywordList, resolveNumber, resolveText, type Context, type Subject } from './references'

// Board checks see consumed keywords and active auras. Stack checks use the
// slot's definition, including effects applied directly to that slot.
function matches(subject: Card | Unit, c: Condition, ctx: Context): boolean {
  if (c.op === 'HAS_TRIBE' || c.op === 'HAS_KEYWORD') {
    const values = typeof c.value === 'string' ? [c.value] : resolveText(ctx, c.value)
    if (c.op === 'HAS_TRIBE') return values.includes(definitionOf(subject).tribe ?? '')
    return keywordList(subject).some((k) => values.includes(k))
  }
  const n = resolveNumber(ctx, c.value)
  if (n === undefined) return false
  switch (c.op) {
    case 'ATTACK_GT':
      return subject.attack > n
    case 'ATTACK_LT':
      return subject.attack < n
    case 'HEALTH_GT':
      return ('hp' in subject ? subject.hp : subject.health) > n
    case 'HEALTH_LT':
      return ('hp' in subject ? subject.hp : subject.health) < n
  }
}

export function satisfied(
  a: Arena,
  m: Unit,
  c: Condition,
  hit?: Hit,
  subject?: Subject,
): boolean {
  const check = (target: Unit | Card) =>
    matches(target, c, { arena: a, source: m, target, subject, hit })
  if (c.target === 'SELF') return check(m)
  if (c.target === 'EVENT_SUBJECT') return !!subject && check(subject)
  if (c.target === 'PREVIOUS_IN_ORDER' || c.target === 'NEXT_IN_ORDER') {
    if (m.orderIndex === null) return false
    const card = a.order[m.side][m.orderIndex + (c.target === 'PREVIOUS_IN_ORDER' ? -1 : 1)]
    return !!card && check(card)
  }
  const friendly = c.target === 'ANY_OTHER_ALLY' || c.target === 'ALL_OTHER_ALLIES'
  const candidates = a.rows[friendly ? m.side : other(m.side)].filter((u) => u !== m && !dying(u))
  if (!candidates.length) return false
  return c.target === 'ANY_OTHER_ALLY' || c.target === 'ANY_ENEMY'
    ? candidates.some(check)
    : candidates.every(check)
}

export function conditionText(c: Condition) {
  if (typeof c.value === 'object')
    return conditionTargets[c.target] + conditionOps[c.op] + ' ' + c.value.ref
  // Existing replay files compare event messages byte for byte.
  if (c.target === 'PREVIOUS_IN_ORDER' && c.op === 'HAS_TRIBE') return '前序种族 ' + c.value
  const value =
    c.op === 'HAS_TRIBE' && typeof c.value === 'string' ? (tribeNames[c.value] ?? c.value) : c.value
  return conditionTargets[c.target] + conditionOps[c.op] + ' ' + value
}
