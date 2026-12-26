import type { Card, Hit, Pending, Unit } from './model'
export function refresh(m: Unit) {
  const extra = m.auraGrants ? m.auraGrants.map((g) => g.keyword) : m.auras.length ? (['剧毒'] as const) : []
  m.keywords = [...new Set([...m.own, ...extra])]
}
function consume(m: Unit, k: '烈毒' | '圣盾') {
  m.own = m.own.filter((x) => x !== k)
  refresh(m)
}
// Each hit uses the original amount. Poison marks a kill, never inflates damage.
function hit(
  source: Unit,
  target: Unit,
  state: Unit | Pending,
  amount: number,
  kind: Hit['kind'],
  shield: boolean,
): Hit {
  const before = state.hp
  const blocked = shield && amount > 0
  const damage = blocked
    ? 0
    : kind === '攻击' && target.keywords.includes('坚韧')
      ? Math.ceil(amount / 2)
      : amount
  if (blocked) {
    if ('shieldLost' in state) state.shieldLost = true
    else consume(state, '圣盾')
  }
  let poison: Hit['poison']
  if (damage > 0) {
    if (source.keywords.includes('烈毒')) {
      poison = '烈毒'
      consume(source, '烈毒')
    }
    if (source.keywords.includes('剧毒')) poison = '剧毒'
    if (poison) state.lethal = true
    state.hp -= damage
  }
  const actual = Math.min(damage, Math.max(0, before))
  return {
    source: source.instanceId,
    target: target.instanceId,
    orderIndex: kind === '渗透' ? target.orderIndex! + 1 : target.orderIndex,
    kind,
    raw: amount,
    damage,
    actual,
    overkill: damage - actual,
    before,
    after: state.hp,
    blocked,
    poison,
  }
}
// Pending state belongs to this parent instance only. Never touch the shared order.
export function deal(
  source: Unit,
  target: Unit,
  amount: number,
  kind: Exclude<Hit['kind'], '渗透'>,
  order: readonly Card[],
) {
  const hits = [hit(source, target, target, amount, kind, target.keywords.includes('圣盾'))]
  const next = target.orderIndex === null ? undefined : order[target.orderIndex + 1]
  if (next && amount > 0 && source.keywords.includes('渗透')) {
    const pending = (target.pending ??= { hp: next.health, lethal: false, shieldLost: false })
    hits.push(
      hit(
        source,
        target,
        pending,
        amount,
        '渗透',
        !!next.keywords?.includes('圣盾') && !pending.shieldLost,
      ),
    )
  }
  return hits
}
export const dying = (m: Unit) => m.lethal || m.hp <= 0
