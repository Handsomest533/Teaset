import { useState, useMemo, useEffect, type CSSProperties } from 'react'
import { simulate, type Card, type Event, type View, type Input, type Result } from '../engine'
import { hasRepair } from '../engine/model'
import { settle, input, isBoss, canReplace, nextRound } from '../run'
import type { Scene } from './Room'
import { LiveCard, definition } from './LiveCard'
import { CardPreview } from './KeywordPanel'
import { ThumbBadge } from './ThumbBadge'
import { recommendReplacement } from './recommend'
import { asset } from './assets'
const outcomes: Record<Result, string> = {
  WIN: '胜利',
  LOSE: '战败',
  MUTUAL: '同归于尽',
  STALEMATE: '僵局',
  ABORT: '战斗异常中止',
}
function duration(e: Event) {
  switch (e.type) {
    case 'ATTACK':
      return 900
    case 'ENTER':
      return 390
    case 'DEATH':
      return 330
    case 'DAMAGE':
      return 520
    case 'TURN':
      return 70
    case 'END':
      return 550
    default:
      return 260
  }
}
function position(frame: Event, unit: View) {
  const row = frame.board[unit.side]
  return {
    x: 50 + (row.findIndex((m) => m.instanceId === unit.instanceId) - (row.length - 1) / 2) * 17.23,
    y: unit.side === 'enemy' ? 28.5 : 71.5,
  }
}
function Board({
  frame,
  impact,
  data,
  speed,
  paused,
}: {
  frame: Event
  impact: Event
  data: Input
  speed: number
  paused: boolean
}) {
  const [focus, hover] = useState<number>()
  const all = [...frame.board.enemy, ...frame.board.player]
  const active = all.find((m) => m.instanceId === focus)
  const dest = all.find((m) => m.instanceId === impact.target)
  const at = active && position(frame, active)
  return (
    <div
      className={'arena' + (paused ? ' paused' : '')}
      style={{ '--speed': speed } as CSSProperties}
    >
      <div
        key={'wood' + impact.seq}
        className={'wood ' + (frame.type === 'ATTACK' ? 'shake' : '')}
      />
      {all.map((m) => {
        const { x, y } = position(frame, m)
        const hit = frame.type !== 'PENDING' && frame.hits?.find((h) => h.target === m.instanceId)
        const lunge = impact.type === 'ATTACK' && impact.source === m.instanceId && dest
        const pos = lunge && position(frame, lunge)
        const base = definition(data, m)
        const tags = [...m.keywords, ...(hasRepair(base) ? ['修理'] : [])].join(' ')
        return (
          <div
            key={m.instanceId}
            className={'fighter' + (lunge ? ' striker' : '')}
            style={{ left: x + '%', top: y + '%' }}
            onMouseEnter={() => hover(m.instanceId)}
            onMouseLeave={() => hover(undefined)}
          >
            <div
              key={lunge ? impact.seq : 0}
              className={
                'bodyToken' +
                (lunge ? ' lunge' : '') +
                (m.keywords.includes('圣盾') ? ' shield' : '')
              }
              style={
                {
                  '--dx': pos ? pos.x - x + 'cqw' : '0px',
                  '--dy': pos ? pos.y - y + 'cqh' : '0px',
                } as CSSProperties
              }
            >
              <div className="tokenArt">
                {m.art && asset(m.art) ? (
                  <img draggable={false} src={asset(m.art)} alt={m.name} />
                ) : (
                  m.name
                )}
              </div>
              <img className="oval" src={asset('oval_minion_frame.png')} alt="" />
              <strong
                className="attack"
                style={{ color: m.attack > base.attack ? '#4ade80' : 'white' }}
              >
                {m.attack}
              </strong>
              <strong
                className="health"
                style={{
                  color: m.hp < m.maxHp ? '#f87171' : m.hp > base.health ? '#4ade80' : 'white',
                  fontSize: m.hp >= 1000 ? '1.7cqw' : undefined,
                }}
              >
                {Math.max(0, m.hp)}
              </strong>
            </div>
            {hit && (
              <div key={'hit-' + frame.seq} className="hit">
                {hit.blocked ? '格挡' : hit.poison || '−' + hit.damage}
              </div>
            )}
            <div className="tags">{tags}</div>
          </div>
        )
      })}
      {active && at && (
        <div
          className={'battlePreview ' + (at.x > 50 ? 'peekL' : 'peekR')}
          style={{
            top: Math.max(10, Math.min(34, at.y - 25)) + '%',
          }}
        >
          <CardPreview
            card={definition(data, active)}
            m={active}
            side={at.x > 50 ? 'left' : 'right'}
          />
        </div>
      )}
    </div>
  )
}
export function Fight({ run: r, save, restart, guide }: Scene & { restart: () => void }) {
  const lock = r.battle!
  const battle = useMemo(() => simulate(input(r)), [lock])
  const log = battle.log
  const [index, jump] = useState(r.result ? log.length : 0)
  const [paused, pause] = useState(false)
  const [speed, pace] = useState(1)
  const [contact, touch] = useState(false)
  const [resultHover, setResultHover] = useState<{
    card: Card
    uses: number
    enemy?: boolean
    left: boolean
  }>()
  const event = log[index]
  const frame = event?.type === 'ATTACK' && !contact ? log[index - 1] : event
  const award = canReplace(r)
  const bossBattle = isBoss(r)
  const bossVictory = bossBattle && (r.result === 'WIN' || r.result === 'MUTUAL')
  const lineupParts = lock.order.map((id) => r.parts.find((p) => p.partId === id)!)
  const enemy = lock.enemies[0]
  const replaceAdvice = useMemo(
    () =>
      guide && award && !bossBattle ? recommendReplacement(r, enemy, lock.order, guide) : undefined,
    [r, enemy, lock.order, guide, award, bossBattle],
  )
  function go(i: number) {
    touch(false)
    setResultHover(undefined)
    jump(i)
    if (i === log.length && !r.result) save(settle(r, lock.battleId, battle.result!, log))
  }
  useEffect(() => {
    if (!event || paused) return
    const windup = event.type === 'ATTACK' && !contact
    const ms = windup
      ? 300
      : duration(event) - (event.type === 'ATTACK' ? 300 : 0) + (index === 0 ? 500 : 0)
    const timer = setTimeout(() => (windup ? touch(true) : go(index + 1)), ms / speed)
    return () => clearTimeout(timer)
  }, [index, paused, speed, contact])
  const replay = () => {
    pause(false)
    go(0)
  }
  if (event)
    return (
      <div className="battleScene">
        <Board frame={frame} impact={event} data={battle.input} speed={speed} paused={paused} />
        <div className="hud">
          <span>{isBoss(r) ? '最终决战' : '第 ' + r.round + ' 轮'}</span>
          {isBoss(r) && frame.board.enemy[0]?.orderIndex != null && (
            <span>
              第 {frame.board.enemy[0].orderIndex + 1} / {lock.enemies.length} 层
            </span>
          )}
        </div>
        <div className="logLine">{frame.message}</div>
        <div className="controls">
          <button onClick={() => pause(!paused)}>{paused ? '继续' : '暂停'}</button>
          <button
            onClick={() => {
              pause(true)
              if (event.type === 'ATTACK' && !contact) touch(true)
              else {
                go(index + 1)
                touch(true)
              }
            }}
          >
            单步
          </button>
          <button onClick={() => pace(speed === 4 ? 1 : speed * 2)}>{speed} 倍速</button>
          <button onClick={replay}>回放</button>
          <button onClick={() => go(log.length)}>跳过战斗</button>
        </div>
      </div>
    )

  if (bossVictory) {
    return (
      <div className="results victory">
        <div className="victoryBadge">终局通关 第 10 轮</div>
        <h1>击败{enemy.name}</h1>
        <div className="victoryMeta">
          <span>击破 {lock.enemies.length} 层首领</span>
          <span>出战 {lineupParts.length} 个部件</span>
          <span>本局种子 {r.seed}</span>
        </div>
        <p className="victoryNote">
          {r.result === 'MUTUAL' ? '与最终首领同归于尽，成功守住了店铺柜台' : '通关阵容 按出战顺序排列 悬停卡牌可查看关键词'}
        </p>
        <div
          className="resultCards victoryRoster"
          style={{ '--count': lineupParts.length } as CSSProperties}
        >
          {lineupParts.map(({ card: c, partId }, idx) => (
            <div
              key={partId}
              className="rosterCard"
              onMouseEnter={(e) =>
                setResultHover({ card: c, uses: 2, left: e.clientX > innerWidth / 2 })
              }
              onMouseLeave={() => setResultHover(undefined)}
            >
              <span className="rosterOrder">第 {idx + 1} 位</span>
              <LiveCard card={c} uses={2} />
            </div>
          ))}
        </div>
        <div className="bottom">
          <button onClick={replay}>回放决战</button>
          <button className="gold" onClick={restart}>
            重新开始
          </button>
        </div>
        {resultHover && (
          <div className={'peek ' + (resultHover.left ? 'peekL' : 'peekR')}>
            <CardPreview
              card={resultHover.card}
              uses={resultHover.uses}
              enemy={resultHover.enemy}
              side={resultHover.left ? 'left' : 'right'}
            />
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="results">
      <div className="eyebrow">
        {bossBattle ? '最终决战 最终编排' : '第 ' + r.round + ' 轮 ' + enemy.name}
      </div>
      <h1>{outcomes[r.result!]}</h1>
      {award ? (
        <p>
          用{' '}
          <em
            className="rewardName"
            onMouseEnter={(e) =>
              setResultHover({ card: enemy, uses: 2, enemy: true, left: e.clientX > innerWidth / 2 })
            }
            onMouseLeave={() => setResultHover(undefined)}
          >
            {enemy.name} {enemy.attack}/{enemy.health}
          </em>{' '}
          替换下方一个部件，新部件有两次出战机会
        </p>
      ) : (
        <p>
          {r.result === 'ABORT'
            ? log.at(-1)?.message
            : bossBattle
              ? '未能击败最终首领，以下为本局最终阵容'
              : '敌方仍有随从，本轮无法替换'}
        </p>
      )}
      {replaceAdvice && (
        <div className="adviceLine">
          <ThumbBadge inline />
          <span>{replaceAdvice.reason}</span>
        </div>
      )}
      <div className="resultCards" style={{ '--count': lock.player.length } as CSSProperties}>
        {lineupParts.map(({ card: c, partId, remainingDeployments }) => {
          const isRec = replaceAdvice?.replacePartId === partId
          return (
            <button
              key={partId}
              className={isRec ? 'recommended' : undefined}
              disabled={!award}
              aria-label={
                (award ? '替换 ' : '') +
                c.name +
                ' ' +
                c.attack +
                '/' +
                c.health +
                (isRec ? ' 推荐替换' : '')
              }
              onMouseEnter={(e) =>
                setResultHover({
                  card: c,
                  uses: bossBattle ? 2 : remainingDeployments,
                  left: e.clientX > innerWidth / 2,
                })
              }
              onMouseLeave={() => setResultHover(undefined)}
              onClick={() => save(nextRound(r, lock.battleId, partId))}
            >
              <LiveCard card={c} uses={bossBattle ? 2 : remainingDeployments} />
              {isRec && <ThumbBadge label="推荐替换" />}
            </button>
          )
        })}
      </div>
      <div className="bottom">
        <button onClick={replay}>回放</button>
        {bossBattle ? (
          <button className="gold" onClick={restart}>
            重新开始
          </button>
        ) : (
          <button className="gold confirmBtn" onClick={() => save(nextRound(r, lock.battleId))}>
            {award && replaceAdvice && replaceAdvice.replacePartId === null && <ThumbBadge inline />}
            {award ? '放弃替换' : r.round === 9 ? '迎战首领' : '下一轮'}
          </button>
        )}
      </div>
      {resultHover && (
        <div className={'peek ' + (resultHover.left ? 'peekL' : 'peekR')}>
          <CardPreview
            card={resultHover.card}
            uses={resultHover.uses}
            enemy={resultHover.enemy}
            side={resultHover.left ? 'left' : 'right'}
          />
        </div>
      )}
    </div>
  )
}
