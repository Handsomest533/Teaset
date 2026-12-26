import {
  hasRepair,
  triggerNames,
  tribeNames,
  type Card,
  type View,
  type Input,
  type Skill,
} from '../engine/model'
import { useLayers, renderLiveCardDataURL, renderDeckBackLayerDataURL, type Face } from './render'
const rarity = { 免费: 'free', 普通: 'common', 稀有: 'rare', 史诗: 'epic', 传说: 'legendary' }
export function definition(data: Input, m: View) {
  return (
    m.orderIndex === null
      ? data.cards?.find((c) => c.cardId === m.cardId)
      : data[m.side][m.orderIndex]
  )!
}
export function face(card: Card, m?: View, base = card, override = false): Face {
  const raw = card.description || ''
  const labels: string[] = (card.effects ?? []).flatMap((e) =>
    e.kind === 'aura'
      ? ['光环']
      : e.on === 'SELF_DEATH'
        ? ['亡语']
        : e.on === 'SELF_ENTER'
          ? ['战吼']
          : e.on in triggerNames
            ? [triggerNames[e.on as Skill]]
            : [],
  )
  if (hasRepair(card)) labels.push('修理')
  const desc = m?.frenzyUsed ? raw.replace('暴怒', '暴怒（已用）') : raw
  const implicit = [...new Set(labels)]
    .filter((k) => !desc.includes(k) && !(k === '光环' && desc))
    .map((k) => (k === '暴怒' && m?.frenzyUsed ? '暴怒（已用）' : k))
  return {
    name: card.name,
    cost: card.cost ?? Math.min(9, Math.max(1, base.attack)),
    art: card.art,
    attack: m?.attack ?? card.attack,
    health: Math.max(0, m?.hp ?? card.health),
    baseAttack: base.attack,
    baseHealth: base.health,
    maxHp: m?.maxHp ?? card.health,
    atkOverride: override,
    tribe: tribeNames[card.tribe ?? ''] ?? card.tribe,
    rarity: rarity[card.rarity ?? '免费'],
    keywords: [...(m?.keywords ?? card.keywords ?? []), ...implicit],
    desc,
  }
}
export function enemyGlow(card: Card) {
  const glow = card.weightRarity ?? card.rarity
  return glow && ['稀有', '史诗', '传说'].includes(glow) ? rarity[glow] : undefined
}
export function LiveCard({
  card,
  m,
  enemy = m?.side === 'enemy',
  uses = 2,
  base,
  override = false,
}: {
  card: Card
  m?: View
  enemy?: boolean
  uses?: number
  base?: Card
  override?: boolean
}) {
  const mode = useLayers(card.art)
  const f = face(card, m, base, override)
  const text = [f.name, f.attack + '/' + f.health, f.tribe, ...f.keywords, f.desc]
    .filter(Boolean)
    .join(' ')
  return (
    <img
      draggable={false}
      className={'liveCard ' + (uses === 1 ? 'dep-half' : uses === 0 ? 'spent' : '')}
      data-frame={mode}
      data-enemy-rarity={enemy ? enemyGlow(card) : undefined}
      alt={text}
      src={renderLiveCardDataURL(f, uses === 1)}
    />
  )
}
export function Back() {
  useLayers()
  return <img draggable={false} className="liveCard" alt="" src={renderDeckBackLayerDataURL()} />
}
