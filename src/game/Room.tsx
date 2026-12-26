import { useRef, useState, useEffect, useMemo, type CSSProperties, type PointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { edit, confirm, exhausted, offers, skip, isBoss, total, type Run, type Part } from '../run'
import { boss } from '../content/examples'
import { type Card } from '../engine'
import { Back, LiveCard } from './LiveCard'
import { CardPreview } from './KeywordPanel'
import { ThumbBadge } from './ThumbBadge'
import { recommendForRoom, type BuildGuide } from './recommend'
import { preloadArt } from './render'
import { asset } from './assets'

export type Scene = { run: Run; save: (r: Run) => void; guide?: BuildGuide }
type Slot = 'window' | 'hand' | 'stack' | 'rival'
const enemySlot = (slot: Slot) => slot === 'window' || slot === 'rival'
type Drag = {
  x: number
  y: number
  active: boolean
  drop: boolean
  slot: Slot
  card: Card
  part?: Part
  index?: number
  uses: number
}
function label(c: Card) {
  return c.name + ' ' + c.attack + '/' + c.health
}
export function Room({ run: r, save, guide }: Scene) {
  const [fan, open] = useState<'closed' | 'open' | 'closing'>('closed')
  const [drag, setDrag] = useState<Drag>()
  const [preview, show] = useState<{ card: Card; uses: number; left: boolean; slot: Slot }>()
  const table = useRef<HTMLDivElement>(null)
  const start = useRef([0, 0])
  const { order, enemy } = r.draft
  const lineup = order.map((id) => r.parts.find((p) => p.partId === id)!)
  const hand = r.parts.filter((p) => !order.includes(p.partId))
  const bossRound = isBoss(r)
  const finalBoss = boss(r.cards)[0]
  const choices = offers(r)
  const index = r.draft.enemyIndex
  const selected =
    index !== undefined && choices[index]?.cardId === enemy
      ? index
      : choices.findIndex((c) => c.cardId === enemy)
  const target = choices[selected]
  const advice = useMemo(() => (guide ? recommendForRoom(r, guide) : undefined), [r, guide])
  const uses = (p?: Part) => (bossRound || !p ? 2 : p.remainingDeployments)
  useEffect(() => {
    preloadArt([...r.cards.map((c) => c.art), finalBoss.art])
  }, [r.cards])
  useEffect(() => {
    if (fan !== 'closing') return
    const id = setTimeout(() => open('closed'), 440)
    return () => clearTimeout(id)
  }, [fan])
  function close() {
    if (fan === 'open') open('closing')
    show(undefined)
  }
  function choose({ slot, card, part, index }: Pick<Drag, 'slot' | 'card' | 'part' | 'index'>) {
    show(undefined)
    if (slot === 'hand' && part) {
      save(edit(r, { ...r.draft, order: [part.partId, ...order] }))
      if (hand.length === 1) open('closed')
    } else if (slot === 'stack') save(edit(r, { ...r.draft, order: order.slice(1) }))
    else if (!bossRound)
      save(
        edit(r, slot === 'window' ? { order, enemy: card.cardId, enemyIndex: index } : { order }),
      )
  }
  function move(e: PointerEvent) {
    if (!drag) return
    const [x, y] = start.current
    if (!drag.active && Math.hypot(e.clientX - x, e.clientY - y) < 6) return
    show(undefined)
    const b = table.current!.getBoundingClientRect()
    const drop =
      drag.slot === 'stack'
        ? e.clientY > b.bottom - 20 || e.clientY - y > 36
        : drag.slot === 'rival'
          ? e.clientY < b.top + 10 || y - e.clientY > 36
          : e.clientX >= b.left &&
            e.clientX <= b.right &&
            e.clientY >= b.top &&
            e.clientY <= b.bottom
    setDrag({ ...drag, active: true, x: e.clientX, y: e.clientY, drop })
  }
  function up() {
    if (!drag) return
    setDrag(undefined)
    if (!drag.active) {
      if (drag.slot === 'hand') close()
      else choose(drag)
    } else if (drag.drop) choose(drag)
  }
  function tile(slot: Slot, card: Card, part?: Part, style?: CSSProperties, index?: number) {
    const left = uses(part)
    const fixed = bossRound && slot === 'rival'
    const name = { window: '选择对手', rival: '撤回对手', hand: '部署', stack: '撤回' }[slot]
    const recWindow = slot === 'window' && !target && advice?.enemyIndex === index
    const recHandNext =
      slot === 'hand' && !!part && (!!target || bossRound) && advice?.nextHandPartId === part.partId
    const recHandLater =
      slot === 'hand' &&
      !!part &&
      (!!target || bossRound) &&
      !recHandNext &&
      !!advice?.order.includes(part.partId)
    const thumbLabel = recWindow
      ? '推荐挑战'
      : recHandNext
        ? advice && advice.order.length > 1
          ? order.length === 0
            ? '先放'
            : '再放'
          : '推荐出战'
        : undefined
    return (
      <button
        key={part?.partId ?? index ?? card.cardId}
        style={style}
        className={'tile ' + slot + (recWindow || recHandNext ? ' recommendedTile' : '')}
        aria-label={
          (fixed ? '最终对手' : name) +
          ' ' +
          label(card) +
          (part ? ' 剩余 ' + part.remainingDeployments + ' 次' : '') +
          (recWindow || recHandNext ? ' 推荐' : '')
        }
        aria-disabled={!left || fixed}
        onPointerEnter={(e) => {
          if (!drag && e.pointerType === 'mouse')
            show({ card, uses: left, left: e.clientX > innerWidth / 2, slot })
        }}
        onPointerLeave={() => show(undefined)}
        onPointerDown={(e) => {
          if (e.button !== 0 || !e.isPrimary || fixed || !left) return
          e.currentTarget.setPointerCapture(e.pointerId)
          start.current = [e.clientX, e.clientY]
          setDrag({
            x: e.clientX,
            y: e.clientY,
            slot,
            index,
            card,
            part,
            uses: left,
            active: false,
            drop: false,
          })
        }}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={() => setDrag(undefined)}
        onClick={(e) => {
          if (!e.detail && left && !fixed) choose({ slot, card, part, index })
        }}
      >
        <LiveCard card={card} uses={left} enemy={enemySlot(slot)} />
        {(recWindow || recHandNext) && <ThumbBadge label={thumbLabel} />}
        {recHandLater && <ThumbBadge subtle />}
      </button>
    )
  }
  const top = hand.findLast((p) => uses(p)) ?? hand.at(-1)
  return (
    <div
      className="room"
      onPointerDown={(e) => {
        if (!(e.target as Element).closest('button')) close()
      }}
    >
      <div
        className={'distant ' + (bossRound ? 'near' : '')}
        onPointerEnter={(e) => {
          if (!drag && e.pointerType === 'mouse')
            show({ card: finalBoss, uses: 2, left: e.clientX > innerWidth / 2, slot: 'window' })
        }}
        onPointerLeave={() => show(undefined)}
      >
        <LiveCard card={finalBoss} enemy />
      </div>
      {!bossRound && (
        <div className="outside">
          {choices.map((c, i) =>
            tile('window', c, undefined, { visibility: i === selected ? 'hidden' : 'visible' }, i),
          )}
        </div>
      )}
      <img className="walls" draggable={false} src={asset('room_minimal.png')} alt="" />
      <div className="hud">
        <span>{bossRound ? '终局 ' + finalBoss.name : '第 ' + r.round + ' / 10 轮'}</span>
        <span>
          {bossRound
            ? '全员解禁'
            : '剩余出战 ' + total(r) + (order.length ? ' → ' + (total(r) - order.length) : '')}
        </span>
      </div>
      <div id="tableWorkspace" ref={table} className={drag?.drop ? 'glow' : ''}>
        <div className="stackWrap">
          {lineup.map((p, i) =>
            i === 0 ? (
              tile('stack', p.card, p, { zIndex: 10 })
            ) : (
              <div
                className="under"
                key={p.partId}
                style={{
                  zIndex: 9 - i,
                  transform: 'translate(' + i * 7 + 'px,' + i * 5 + 'px)',
                  filter: 'brightness(' + Math.max(0.4, 1 - i * 0.1) + ')',
                }}
              >
                <LiveCard card={p.card} uses={uses(p)} />
              </div>
            ),
          )}
        </div>
        {exhausted(r) ? (
          <button className="gold" onClick={() => save(skip(r, r.round))}>
            出战次数已用尽 跳过
          </button>
        ) : (target || bossRound) && order.length > 0 ? (
          <button className="gold confirmBtn" onClick={() => save(confirm(r))}>
            {advice?.readyToConfirm && <ThumbBadge inline />}
            确认出战
          </button>
        ) : null}
        {target && tile('rival', target)}
      </div>
      {fan === 'closed' && top && (
        <button
          id="deckPileBtn"
          aria-label="展开部件"
          onPointerEnter={(e) => {
            if (!drag && e.pointerType === 'mouse')
              show({ card: top.card, uses: uses(top), left: true, slot: 'hand' })
          }}
          onPointerLeave={() => show(undefined)}
          onClick={() => {
            show(undefined)
            open('open')
          }}
        >
          {[3, 2, 1].map((i) => (
            <div
              key={i}
              className="under"
              style={{
                transform: 'translate(' + i * 3 + 'px,' + i * 2.5 + 'px)',
                filter: 'brightness(' + (0.62 - i * 0.1) + ')',
              }}
            >
              <Back />
            </div>
          ))}
          <div className="under">
            <LiveCard card={top.card} uses={uses(top)} />
          </div>
          {(target || bossRound) && advice?.nextHandPartId && <ThumbBadge label="去选牌" />}
        </button>
      )}
      {fan !== 'closed' && (
        <div className={'fan ' + fan}>
          {hand.map((p, i) => {
            const dist = i - (hand.length - 1) / 2
            return tile('hand', p.card, p, {
              left: 50 + dist * 10.5 + '%',
              top: dist * dist * 0.55 - 2 + '%',
              zIndex: 10 + i,
              transform: 'translateX(-50%) rotate(' + dist * 2.7 + 'deg)',
              animationDelay: (fan === 'open' ? hand.length - 1 - i : i) * 30 + 'ms',
              '--slide': (4.2 - dist) * 90 + '%',
            } as CSSProperties)
          })}
        </div>
      )}
      <div className="instruction">
        {drag?.active
          ? drag.slot === 'stack'
            ? '向下拖动撤回部件'
            : drag.slot === 'rival'
              ? '向上拖动撤回对手'
              : '拖到桌面松手'
          : advice?.hint
            ? advice.hint
            : fan === 'open'
              ? '向上拖动部件 后放先出'
              : !target && !bossRound
                ? '将窗外的对手拖上桌面'
                : !order.length
                  ? '点右下角牌堆，向上拖动部件'
                  : order.length + ' 个部件 最上方先出战'}
      </div>
      {preview && !drag?.active && (
        <div className={'peek ' + (preview.left ? 'peekL' : 'peekR')}>
          <CardPreview
            card={preview.card}
            uses={preview.uses}
            enemy={enemySlot(preview.slot)}
            side={preview.left ? 'left' : 'right'}
          />
        </div>
      )}
      {drag?.active &&
        createPortal(
          <div id="dragGhost" style={{ left: drag.x, top: drag.y }}>
            <LiveCard card={drag.card} uses={drag.uses} enemy={enemySlot(drag.slot)} />
          </div>,
          document.body,
        )}
    </div>
  )
}
