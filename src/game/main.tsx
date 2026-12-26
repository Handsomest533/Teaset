import { createRoot } from 'react-dom/client'
import { useState } from 'react'
import { start, restore, SAVE_KEY, type Run } from '../run'
import { type Card } from '../engine'
import content from '../content/cards.json'
import { Room } from './Room'
import { Fight } from './Fight'
import { RulesModal } from './RulesModal'
import { GuideModal } from './GuideModal'
import { ThumbIcon } from './ThumbBadge'
import { findGuide, GUIDE_STORAGE_KEY, guideProgress } from './recommend'
import './game.css'

function fresh() {
  return start(content.cards as Card[], crypto.getRandomValues(new Uint32Array(1))[0])
}
function load() {
  try {
    const raw = localStorage.getItem(SAVE_KEY)
    if (raw) return { run: restore(raw), error: '' }
    const run = fresh()
    localStorage.setItem(SAVE_KEY, JSON.stringify(run))
    return { run, error: '' }
  } catch {
    return { run: null, error: '无法读取进度。重新开局会覆盖本机的旧存档。' }
  }
}
function loadGuideId(): string | null {
  try {
    const id = localStorage.getItem(GUIDE_STORAGE_KEY)
    return findGuide(id) ? id : null
  } catch {
    return null
  }
}
function Game() {
  const [{ run, error }, update] = useState(load)
  const [reset, ask] = useState(false)
  const [showRules, setShowRules] = useState(false)
  const [showGuide, setShowGuide] = useState(false)
  const [trackedId, setTrackedId] = useState<string | null>(loadGuideId)
  const guide = findGuide(trackedId)
  const progress = run && guide ? guideProgress(run, guide) : undefined

  function save(next: Run) {
    let error = ''
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(next))
    } catch {
      error = '进度未保存，请检查浏览器的存储权限或剩余空间。'
    }
    update({ run: next, error })
  }
  function selectGuide(id: string | null) {
    setTrackedId(id)
    try {
      if (id) localStorage.setItem(GUIDE_STORAGE_KEY, id)
      else localStorage.removeItem(GUIDE_STORAGE_KEY)
    } catch {
      /* ignore storage errors */
    }
  }
  function restart() {
    ask(false)
    save(fresh())
  }
  return (
    <main id="stage">
      {run &&
        (run.battle ? (
          <Fight key={run.battle.battleId} run={run} save={save} restart={restart} guide={guide} />
        ) : (
          <Room key={run.seed + '-' + run.round} run={run} save={save} guide={guide} />
        ))}
      {run && (
        <div className="topLeft">
          <button
            className={'topBtn guideTrigger' + (guide ? ' active' : '')}
            onClick={() => setShowGuide(true)}
          >
            {guide && <ThumbIcon />}
            {guide && progress
              ? `阵容推荐 ${guide.name} ${progress.owned}/${progress.total}`
              : '阵容推荐'}
          </button>
        </div>
      )}
      {run && (
        <div className="topRight">
          <button className="topBtn" onClick={() => setShowRules(true)}>
            规则说明
          </button>
          <button className="topBtn reset" onClick={() => ask(true)}>
            重新开局
          </button>
        </div>
      )}
      {showGuide && run && (
        <GuideModal
          run={run}
          trackedId={trackedId}
          onSelect={selectGuide}
          onClose={() => setShowGuide(false)}
        />
      )}
      {showRules && <RulesModal onClose={() => setShowRules(false)} />}
      {(reset || !run) && (
        <div className="dialog" role="dialog">
          <div>
            <h2>{run ? '放弃当前进度？' : error}</h2>
            {run && <button onClick={() => ask(false)}>继续本局</button>}
            <button className="gold" onClick={restart}>
              重新开局
            </button>
          </div>
        </div>
      )}
      {run && error && <div className="warning">{error}</div>}
    </main>
  )
}
createRoot(document.getElementById('root')!).render(<Game />)
