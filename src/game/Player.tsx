import { useState, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import type { Battle, Event, View, Card } from '../engine'
import { definition } from './LiveCard'
import { CardPreview } from './KeywordPanel'
import { extractKeywords } from './keywords'
import { hasRepair, triggerNames } from '../engine/model'
import './style.css'

export function Brand({ editor = false }: { editor?: boolean }) {
  return (
    <div className="brand">
      <svg
        width="37"
        height="39"
        viewBox="0 0 40 42"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        aria-hidden="true"
      >
        <path d="M3 9 34 3l3 4L6 14zM8 7l26 7 2-4L11 3z" fill="#d8ad6a" />
        <path d="M8 14v13m24-13v13M20 11v9M7 32l7-4 6 10 6-10 7 4" />
        <path d="m13 23 7-4 7 4-2 7-5 4-5-4z" fill="#30271d" />
        <path d="m15 25 3 2m7-2-3 2" />
      </svg>
      <strong>整理好的傀儡</strong>
      <span>{editor ? '战斗试验台' : '战斗演示'}</span>
    </div>
  )
}
function Token({ m, card }: { m: View; card: Card }) {
  const [broken, setBroken] = useState(false)
  const [hover, show] = useState<{ left: number; top: number; side: 'left' | 'right' }>()
  const tags = [
    ...m.keywords,
    ...(m.abilities ?? []).map((s) => triggerNames[s] + (s === 'FRENZY' && m.frenzyUsed ? '已用' : '')),
    ...(hasRepair(card) ? ['修理'] : []),
  ].join(' ')
  const fatal = m.lethal || m.hp <= 0
  return (
    <div
      className={'unit' + (fatal ? ' fallen' : '')}
      onMouseEnter={(e) => {
        const b = e.currentTarget.getBoundingClientRect()
        const hasKw = extractKeywords(card, m).length > 0
        const totalW = hasKw ? 448 : 224
        const fitsRight = b.right + 10 + totalW <= innerWidth
        const side: 'left' | 'right' = fitsRight ? 'left' : 'right'
        const left = fitsRight ? b.right + 8 : Math.max(8, b.left - totalW - 8)
        const top = Math.max(8, Math.min(innerHeight - 320, b.top - 48))
        show({ left, top, side })
      }}
      onMouseLeave={() => show(undefined)}
      title={
        '实例 #' +
        m.instanceId +
        ' ' +
        m.kind +
        ' ' +
        (m.orderIndex === null ? '普通召唤物' : '编排第 ' + (m.orderIndex + 1) + ' 位') +
        (m.auras.length ? ' 光环来源 #' + m.auras.join('、') : '')
      }
    >
      <div className="portrait">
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
              <CardPreview m={m} card={card} side={hover.side} />
            </div>,
            document.body,
          )}
        <div className="face">
          {m.art && !broken ? (
            <img src={'./assets/' + m.art} alt="" onError={() => setBroken(true)} />
          ) : (
            <b>{m.name.slice(0, 2)}</b>
          )}
        </div>
        <img className="rim" src="./assets/oval_minion_frame.png" alt="" />
        <b className={m.attack >= 100 ? 'attack compact' : 'attack'}>{m.attack}</b>
        <b className={m.hp >= 100 ? 'life compact' : 'life'}>{Math.max(0, m.hp)}</b>
      </div>
      <div className="unitname">
        {m.name} <small>#{m.instanceId}</small>
      </div>
      <div className="tags">{fatal ? '待结算死亡' : tags}</div>
      {m.pending && (
        <div className="waiting">
          后继 {m.pending.lethal || m.pending.hp <= 0 ? '登场即死' : '剩 ' + m.pending.hp + ' 血'}
        </div>
      )}
    </div>
  )
}
const eventNames: Record<Event['type'], string> = {
  ENTER: '登场',
  ATTACK: '交战',
  DEATH: '死亡',
  AURA: '光环',
  DAMAGE: '伤害',
  BLOCKED: '放不下',
  PENDING: '渗透',
  CONDITION: '条件',
  TRIGGER: '触发',
  EFFECT: '效果',
  TURN: '结算',
  END: '结束',
  ABORT: '中止',
}
function Log({ log, pos, go }: { log: Event[]; pos: number; go: (i: number) => void }) {
  const current = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const button = current.current
    const container = button?.parentElement
    if (!button || !container) return
    const r = button.getBoundingClientRect(),
      box = container.getBoundingClientRect()
    if (r.top < box.top || r.bottom > box.bottom) container.scrollTop += r.top - box.top - 10
  }, [pos])
  return (
    <aside className="panel journal">
      <h2>
        战斗日志{' '}
        <small>
          {pos + 1} / {log.length}
        </small>
      </h2>
      <div className="events">
        {log.map((e, i) => (
          <button
            key={i}
            ref={pos === i ? current : null}
            className={'event ' + (pos === i ? 'here ' : i > pos ? 'future ' : '') + e.type}
            onClick={() => go(i)}
          >
            <div>
              <small>{String(i + 1).padStart(3, '0')}</small>
              <em>{eventNames[e.type]}</em>
            </div>
            {e.message}
          </button>
        ))}
      </div>
    </aside>
  )
}
export function Player({ battle }: { battle: Battle }) {
  const log = battle.log
  const last = log.length - 1
  const start = Math.min(1, last)
  const [pos, setPos] = useState(start)
  const [playing, play] = useState(false)
  const [speed, setSpeed] = useState(1)
  const go = (i: number) => {
    play(false)
    setPos(Math.min(last, Math.max(0, i)))
  }
  const now = log[pos]
  useEffect(() => {
    if (!playing) return
    if (pos === last) {
      play(false)
      return
    }
    const id = setTimeout(() => {
      const next = log[pos + 1]
      if (battle.input.targets && next.type === 'TURN' && turn === 7) play(false)
      setPos(pos + 1)
    }, 670 / speed)
    return () => clearTimeout(id)
  }, [pos, playing, speed, last])
  const nextTurn = log.findIndex((e, i) => i > pos && e.type === 'TURN')
  const turn = log.slice(0, pos + 1).filter((e) => e.type === 'ATTACK').length
  const row = (side: 'enemy' | 'player') => (
    <section className={'lane ' + side}>
      <div className="camp">
        {side === 'enemy' ? '敌方' : '己方'} <small>{now.board[side].length} / 3</small>
      </div>
      {now.board[side].map((m) => (
        <Token m={m} card={definition(battle.input, m)} key={m.instanceId} />
      ))}
      {!now.board[side].length && <span className="empty">暂无随从</span>}
    </section>
  )
  return (
    <>
      <section className="panel theatre">
        <h2>
          战场{' '}
          <small>
            {turn ? '第 ' + turn + ' 次交战' : '开场'} 种子 {battle.input.seed}
          </small>
        </h2>
        <div className="wood">
          {row('enemy')}
          <div className={'ribbon ' + (now.result ? 'result' : '')} aria-live="polite">
            {now.message}
          </div>
          {row('player')}
        </div>
        <div className="transport">
          <input
            type="range"
            aria-label="回放进度"
            min={0}
            max={last}
            value={pos}
            onChange={(e) => go(+e.target.value)}
          />
          <div className="buttons">
            <button onClick={() => go(start)} title="返回双方开场">
              重置
            </button>
            <button disabled={pos === 0} onClick={() => go(pos - 1)}>
              上一步
            </button>
            <button
              className="gold"
              onClick={() => {
                if (pos === last) setPos(start)
                play(!playing)
              }}
            >
              {playing ? 'Ⅱ 暂停' : pos === last ? '↻ 重播' : '▶ 播放'}
            </button>
            <button disabled={pos === last} onClick={() => go(pos + 1)}>
              单步
            </button>
            <button disabled={pos === last} onClick={() => go(nextTurn < 0 ? last : nextTurn)}>
              下一击
            </button>
            <button disabled={pos === last} onClick={() => go(last)}>
              跳至结局
            </button>
            <select aria-label="播放倍速" value={speed} onChange={(e) => setSpeed(+e.target.value)}>
              {[0.5, 1, 2, 4, 8].map((n) => (
                <option value={n} key={n}>
                  {n}×
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>
      <Log log={log} pos={pos} go={go} />
    </>
  )
}
