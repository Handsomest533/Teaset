import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Card } from '../engine'
import type { Run } from '../run'
import { BUILD_GUIDES, guideProgress, type BuildGuide } from './recommend'
import { LiveCard } from './LiveCard'
import { CardPreview } from './KeywordPanel'
import { extractKeywords } from './keywords'

export function GuideModal({
  run,
  trackedId,
  onSelect,
  onClose,
}: {
  run: Run
  trackedId: string | null
  onSelect: (id: string | null) => void
  onClose: () => void
}) {
  const [hover, setHover] = useState<{
    card: Card
    left: number
    top: number
    side: 'left' | 'right'
  }>()

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const cardById = new Map(run.cards.map((c) => [c.cardId, c]))
  const ownedIds = new Set(run.parts.map((p) => p.card.cardId))

  function showHover(e: React.MouseEvent, card: Card) {
    const b = e.currentTarget.getBoundingClientRect()
    const hasKw = extractKeywords(card).length > 0
    const totalW = hasKw ? 430 : 210
    const fitsRight = b.right + 12 + totalW <= innerWidth
    const side: 'left' | 'right' = fitsRight ? 'left' : 'right'
    const left = fitsRight ? b.right + 10 : Math.max(8, b.left - totalW - 10)
    const top = Math.max(10, Math.min(innerHeight - 310, b.top - 24))
    setHover({ card, left, top, side })
  }

  function toggleTrack(guide: BuildGuide) {
    if (trackedId === guide.id) {
      onSelect(null)
    } else {
      onSelect(guide.id)
      onClose()
    }
  }

  return (
    <div
      className="dialog rulesBackdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="guideTitle"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="rulesModal guideModal">
        <div className="rulesHeader">
          <div>
            <h2 id="guideTitle">阵容推荐</h2>
            <div className="guideSub">
              跟踪后，大拇指会提示选敌、出战和替换。决战时优先试算所选阵容，再根据手牌调整顺序和补位。
            </div>
          </div>
          <button className="rulesClose" onClick={onClose} aria-label="关闭阵容推荐">
            关闭
          </button>
        </div>
        <div className="rulesBody guideList">
          {BUILD_GUIDES.map((guide) => {
            const active = trackedId === guide.id
            const prog = guideProgress(run, guide)
            const helperCards = guide.helpers
              .map((id) => cardById.get(id))
              .filter((c): c is Card => !!c)
            return (
              <section
                key={guide.id}
                className={'guideCard' + (active ? ' tracked' : '')}
              >
                <div className="guideHead">
                  <div className="guideTitleRow">
                    <h3>{guide.name}</h3>
                    <span className="guideTag">{guide.tag}</span>
                    <span className="guideProg">
                      核心进度 {prog.owned} / {prog.total}
                    </span>
                  </div>
                  <button
                    className={active ? 'guideTrackBtn active' : 'gold guideTrackBtn'}
                    onClick={() => toggleTrack(guide)}
                  >
                    {active ? '取消跟踪' : '跟踪此阵容'}
                  </button>
                </div>
                <p className="guideDesc">{guide.summary}</p>
                <div className="guideLineup">
                  {guide.lineup.map((id, idx) => {
                    const card = cardById.get(id)
                    if (!card) return null
                    const have = ownedIds.has(id)
                    return (
                      <div
                        key={id + '-' + idx}
                        className={'guideSlot' + (have ? ' owned' : ' missing')}
                        onMouseEnter={(e) => showHover(e, card)}
                        onMouseLeave={() => setHover(undefined)}
                      >
                        <span className="guideIdx">
                          {idx + 1} {have ? '已有' : ''}
                        </span>
                        <LiveCard card={card} uses={have ? 2 : 0} />
                      </div>
                    )
                  })}
                </div>
                {helperCards.length > 0 && (
                  <div className="guideHelpers">
                    <span className="helperTitle">过渡与配套</span>
                    {helperCards.map((c) => {
                      const have = ownedIds.has(c.cardId)
                      return (
                        <span
                          key={c.cardId}
                          className={'helperChip' + (have ? ' owned' : '')}
                          onMouseEnter={(e) => showHover(e, c)}
                          onMouseLeave={() => setHover(undefined)}
                        >
                          {c.name}
                          {have ? ' 已有' : ''}
                        </span>
                      )
                    })}
                  </div>
                )}
              </section>
            )
          })}
        </div>
      </div>
      {hover &&
        createPortal(
          <div
            className="editorHoverPreview"
            style={{
              position: 'fixed',
              pointerEvents: 'none',
              zIndex: 9999,
              left: hover.left,
              top: hover.top,
            }}
          >
            <CardPreview card={hover.card} side={hover.side} />
          </div>,
          document.body,
        )}
    </div>
  )
}
