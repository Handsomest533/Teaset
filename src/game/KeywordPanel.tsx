import type { Card, View } from '../engine/model'
import { extractKeywords } from './keywords'
import { LiveCard } from './LiveCard'

export function KeywordPanel({
  card,
  m,
  compact = false,
}: {
  card: Card
  m?: View
  compact?: boolean
}) {
  const items = extractKeywords(card, m)
  if (!items.length) return null
  return (
    <div className={'kwPanel' + (compact ? ' compact' : '')} role="tooltip" aria-label="关键词说明">
      {items.map((item) => (
        <div className="kwItem" key={item.name}>
          <div className="kwName">{item.name}</div>
          <div className="kwDesc">{item.desc}</div>
        </div>
      ))}
    </div>
  )
}

export function CardPreview({
  card,
  m,
  uses = 2,
  enemy,
  base,
  override = false,
  side = 'left',
}: {
  card: Card
  m?: View
  uses?: number
  enemy?: boolean
  base?: Card
  override?: boolean
  side?: 'left' | 'right'
}) {
  return (
    <div className={'cardPreview ' + (side === 'right' ? 'fromRight' : 'fromLeft')}>
      <div className="previewCard">
        <LiveCard card={card} m={m} uses={uses} enemy={enemy} base={base} override={override} />
      </div>
      <KeywordPanel card={card} m={m} />
    </div>
  )
}
