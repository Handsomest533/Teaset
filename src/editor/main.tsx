import { useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { createRoot } from 'react-dom/client'
import read from 'read-excel-file'
import {
  simulate,
  keywords,
  abilities,
  skills,
  triggerNames,
  exportReplay,
  importReplay,
  type Battle,
  type Input,
  type Side,
  type Card,
} from '../engine'
import { hasRepair } from '../engine/model'
import { boss, demo, keywordDemo } from '../content/examples'
import { compileBook, readSheets } from '../content/workbook'
import generated from '../content/cards.json'
import { Player, Brand } from '../game/Player'
import { LiveCard } from '../game/LiveCard'
import { KeywordPanel } from '../game/KeywordPanel'
import './editor.css'

const cards = generated.cards as Card[]
const initial = () => ({ ...demo(), cards })
function save(battle: Battle) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([exportReplay(battle)], { type: 'application/json' }))
  a.download = '战斗复现-' + battle.input.seed + '.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}
function Upload({
  accept,
  load,
  children,
}: {
  accept: string
  load: (file: File) => void
  children: ReactNode
}) {
  return (
    <label className="upload">
      {children}
      <input
        type="file"
        accept={accept}
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) load(file)
          e.target.value = ''
        }}
      />
    </label>
  )
}
function Roster({
  data,
  side,
  update,
}: {
  data: Input
  side: Side
  update: (list: Card[]) => void
}) {
  const [open, toggle] = useState(-1)
  const [kwHover, setKwHover] = useState<{ card: Card; left: number; top: number }>()
  const list = data[side],
    isBoss =
      side === 'enemy' &&
      list.length > 1 &&
      (list.every((c) => c.lineup === 'BOSS') ||
        (list.length === 100 && list[0].cardId === 'boss-100'))
  const edit = (i: number, changes: Partial<Card>) =>
    update(list.map((v, j) => (i === j ? { ...v, ...changes } : v)))
  const move = (i: number, j: number) => {
    if (i === j || i < 0 || j < 0 || j >= list.length || i >= list.length) return
    const items = list.slice()
    items.splice(j, 0, ...items.splice(i, 1))
    toggle(-1)
    update(items)
  }
  function select(id: string) {
    const c = data.cards?.find((c) => c.cardId === id)
    if (c) update(isBoss ? [c] : [...list, c])
  }
  return (
    <section className={'roster ' + side}>
      <h3>
        {side === 'enemy' ? '敌方' : '己方'}编排 <small>{list.length} 张</small>
        <button
          className="clear"
          disabled={!list.length}
          onClick={() => {
            update([])
            toggle(-1)
          }}
        >
          清空
        </button>
      </h3>
      {isBoss ? (
        <div className="slot">
          {list[0].name}　{list[0].attack}/{list[0].health} → {list.at(-1)!.attack}/
          {list.at(-1)!.health}
        </div>
      ) : (
        list.map((c, i) => (
          <div key={i}>
            <div
              className={'slot ' + (i === open ? 'chosen' : '')}
              draggable
              onDragStart={(e) => e.dataTransfer.setData('text/plain', side + ':' + i)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault()
                const [s, n] = e.dataTransfer.getData('text/plain').split(':')
                if (s === side) move(+n, i)
              }}
            >
              <span className="handle" title="拖动调整顺序">
                ⠿
              </span>
              <button
                className="entry"
                onClick={() => {
                  setKwHover(undefined)
                  toggle(i === open ? -1 : i)
                }}
                title="点击调整攻血与关键词"
              >
                <strong>{c.name}</strong>
                <small>
                  {[
                    ...(c.keywords ?? []),
                    ...abilities(c).map((s) => triggerNames[s]),
                    ...(hasRepair(c) ? ['修理'] : []),
                  ].join(' ')}
                </small>
                <b>
                  {c.attack} / {c.health}
                </b>
              </button>
              <button
                className="remove"
                aria-label={'移出 ' + c.name}
                onClick={() => {
                  toggle(-1)
                  update(list.filter((_, j) => i !== j))
                }}
              >
                ×
              </button>
            </div>
            {open === i && (
              <div className="edit">
                <div
                  style={{ width: '68%', margin: '0 auto' }}
                  onMouseEnter={(e) => {
                    const b = e.currentTarget.getBoundingClientRect()
                    setKwHover({
                      card: c,
                      left: Math.min(innerWidth - 235, b.right + 12),
                      top: Math.max(8, Math.min(innerHeight - 280, b.top)),
                    })
                  }}
                  onMouseLeave={() => setKwHover(undefined)}
                >
                  <LiveCard
                    card={c}
                    base={data.cards?.find((x) => x.cardId === c.cardId)}
                    override={data.cards?.some(
                      (x) => x.cardId === c.cardId && x.attack !== c.attack,
                    )}
                  />
                </div>
                {kwHover &&
                  createPortal(
                    <div
                      style={{
                        position: 'fixed',
                        pointerEvents: 'none',
                        zIndex: 9999,
                        left: kwHover.left,
                        top: kwHover.top,
                      }}
                    >
                      <KeywordPanel card={kwHover.card} />
                    </div>,
                    document.body,
                  )}
                <div className="numbers">
                  {(['attack', 'health'] as const).map((k) => (
                    <label key={k}>
                      {k === 'attack' ? '攻击' : '生命'}{' '}
                      <input
                        type="number"
                        min={k === 'attack' ? 0 : 1}
                        value={c[k]}
                        onChange={(e) => edit(i, { [k]: +e.target.value })}
                      />
                    </label>
                  ))}
                </div>
                <div className="checks">
                  {keywords.map((k) => (
                    <label key={k}>
                      <input
                        type="checkbox"
                        checked={!!c.keywords?.includes(k)}
                        onChange={(e) =>
                          edit(i, {
                            keywords: e.target.checked
                              ? [...(c.keywords ?? []), k]
                              : c.keywords?.filter((x) => x !== k),
                          })
                        }
                      />
                      {k}
                    </label>
                  ))}
                </div>
                <p>触发效果 新勾选的项用于试战，默认自身 +1/+1。导入的效果按表格执行。</p>
                <div className="checks triggers">
                  {skills.map((on) => (
                    <label key={on}>
                      <input
                        type="checkbox"
                        checked={abilities(c).includes(on)}
                        onChange={(e) => {
                          const effects = c.effects ?? []
                          if (!e.target.checked) {
                            edit(i, {
                              effects: effects.filter((v) => v.kind !== 'trigger' || v.on !== on),
                            })
                            return
                          }
                          const original = data.cards
                            ?.find((v) => v.cardId === c.cardId)
                            ?.effects?.filter((v) => v.kind === 'trigger' && v.on === on)
                          edit(i, {
                            effects: original?.length
                              ? [...effects, ...original]
                              : [
                                  ...effects,
                                  {
                                    kind: 'trigger',
                                    on,
                                    actions: [
                                      {
                                        op: 'ADD_STATS',
                                        attack: 1,
                                        health: 1,
                                        duration: 'BATTLE',
                                        target: 'SELF',
                                      },
                                    ],
                                  },
                                ],
                          })
                        }}
                      />
                      {triggerNames[on]}
                    </label>
                  ))}
                </div>
                {c.description && <p>{c.description}</p>}
                <button disabled={i === 0} onClick={() => move(i, i - 1)}>
                  上移
                </button>{' '}
                <button disabled={i === list.length - 1} onClick={() => move(i, i + 1)}>
                  下移
                </button>
              </div>
            )}
          </div>
        ))
      )}
      <select
        aria-label={side === 'enemy' ? '添加敌方随从' : '添加己方随从'}
        className="add"
        value=""
        onChange={(e) => select(e.target.value)}
      >
        <option value="" disabled>
          {isBoss ? '改为单只随从' : '＋ 添加随从'}
        </option>
        {data.cards?.map((c) => (
          <option value={c.cardId} key={c.cardId}>
            {c.cardId}　{c.name}　{c.attack}/{c.health}
          </option>
        ))}
      </select>
    </section>
  )
}
function App() {
  const [data, set] = useState<Input>(initial)
  const [battle, show] = useState(() => simulate(data))
  const [rev, bump] = useState(0)
  const [error, report] = useState('')
  const [dirty, mark] = useState(false)
  const [source, sourceName] = useState('内置配置')
  const [preset, select] = useState('demo')
  function change(d: Partial<Input>) {
    set({ ...data, ...d })
    mark(true)
    report('')
  }
  function start(d: Input, mode: string, replay?: Battle) {
    try {
      if (!Number.isInteger(d.seed) || d.seed < 0 || d.seed > 4294967295)
        throw Error('随机种子应为 0 到 4294967295 的整数')
      for (const c of [...d.player, ...d.enemy]) {
        if (
          !Number.isInteger(c.attack) ||
          c.attack < 0 ||
          c.attack > 1000000 ||
          !Number.isInteger(c.health) ||
          c.health < 1 ||
          c.health > 1000000
        )
          throw Error(c.name + ' 的攻击需为非负整数，生命需为正整数，两者最大为 1000000。')
      }
      const b = replay ?? simulate(d)
      set(d)
      select(mode)
      show(b)
      mark(false)
      bump((x) => x + 1)
      report('')
      return true
    } catch (e) {
      report(e instanceof Error ? e.message : '无法模拟')
    }
  }
  function choose(mode: string) {
    const base = { contentVersion: data.contentVersion, cards: data.cards, seed: data.seed }
    switch (mode) {
      case 'demo':
        return start({ ...demo(), ...base }, mode)
      case 'triggers':
        return start({ ...keywordDemo(), ...base }, mode)
      case 'pierce':
        return start(
          {
            ...base,
            player: [
              { cardId: 'P', name: '穿刺者', attack: 1, health: 1, keywords: ['剧毒', '渗透'] },
            ],
            enemy: boss(data.cards),
          },
          mode,
        )
      case 'lineups':
        return start(
          {
            ...base,
            player: data.cards!.filter((c) => c.lineup === 'STARTER'),
            enemy: boss(data.cards),
          },
          mode,
        )
      case 'boss':
        return start(
          {
            ...base,
            player: [{ cardId: 'test', name: '挑战者', attack: 100, health: 5051 }],
            enemy: boss(data.cards),
          },
          mode,
        )
      case 'custom':
        change({ targets: undefined })
        select(mode)
    }
  }
  async function load(file: File) {
    try {
      if (file.name.toLowerCase().endsWith('.json')) {
        const b = importReplay(await file.text())
        start({ ...b.input, cards: b.input.cards ?? cards }, 'replay', b)
        sourceName('复现文件')
        return
      }
      const bytes = await file.arrayBuffer()
      const book = await readSheets((sheet) => read(bytes, { sheet }))
      const content = compileBook(book)
      const paths = [...new Set(content.cards.flatMap((c) => (c.art ? [c.art] : [])))]
      const valid = new Set<string>()
      await Promise.all(
        paths.map(async (path) => {
          const img = new Image()
          img.src = './assets/' + path
          try {
            await img.decode()
            valid.add(path)
          } catch {
            /* compileBook reports the source row */
          }
        }),
      )
      compileBook(book, (path) => valid.has(path))
      const byId = new Map(content.cards.map((c) => [c.cardId, c]))
      const updated = (side: Side) =>
        data[side].map((c) => byId.get(c.cardId)).filter((c): c is Card => !!c)
      const player =
          preset === 'lineups'
            ? content.cards.filter((c) => c.lineup === 'STARTER')
            : updated('player'),
        enemy = updated('enemy')
      const keepDemo = preset === 'demo' && player.length === 3 && enemy.length === 1
      const success = start(
        {
          player: player.length ? player : [content.cards[0]],
          enemy:
            preset === 'boss' ||
            preset === 'lineups' ||
            preset === 'pierce' ||
            (data.enemy[0]?.lineup === 'BOSS' && data.enemy.length > 1) ||
            (data.enemy[0]?.cardId === 'boss-100' && data.enemy.length === 100)
              ? boss(content.cards)
              : enemy.length
                ? enemy
                : [content.cards.at(-1)!],
          cards: content.cards,
          seed: data.seed,
          contentVersion: 'excel-1',
          targets: keepDemo ? demo().targets : undefined,
        },
        keepDemo ? 'demo' : 'custom',
      )
      if (success) sourceName(file.name)
    } catch (e) {
      report(e instanceof Error ? e.message : '文件读取失败')
    }
  }
  return (
    <>
      <header>
        <Brand editor />
        <div className="actions">
          <span className="source">
            {source} {data.cards?.length} 张
          </span>
          <Upload accept=".xlsx" load={load}>
            导入 Excel
          </Upload>
          <Upload accept=".json" load={load}>
            载入复现
          </Upload>
          <button onClick={() => save(battle)} disabled={dirty}>
            导出复现
          </button>
        </div>
      </header>
      {error && (
        <div className="error" role="alert">
          {error}
          <button onClick={() => report('')}>关闭</button>
        </div>
      )}
      <main>
        <aside className="panel setup">
          <h2>
            测试阵容{' '}
            <small>{data.legacyInitiative ? '旧规则 敌方先手' : '多者先攻，同数敌先'}</small>
          </h2>
          <div className="scroll">
            <select
              className="preset"
              aria-label="测试场景"
              value={preset}
              onChange={(e) => choose(e.target.value)}
            >
              <option value="demo">复生分支 A → B → C</option>
              <option value="triggers">战吼与暴怒 两种消灭</option>
              <option value="pierce">剧毒渗透 双层致死</option>
              <option value="boss">最终 Boss 100 / 5051</option>
              {data.cards?.some((c) => c.lineup === 'STARTER') && (
                <option value="lineups">初始傀儡 → 最终 Boss</option>
              )}
              <option value="custom">自由编排 随机目标</option>
              {preset === 'replay' && <option value="replay">文件复现</option>}
            </select>
            {(['player', 'enemy'] as const).map((side) => (
              <Roster
                key={rev + side}
                side={side}
                data={data}
                update={(list) => {
                  const sameOrder =
                    list.length === data[side].length &&
                    list.every((v, i) => data[side][i].cardId === v.cardId)
                  if (!sameOrder) select('custom')
                  change({ [side]: list, targets: sameOrder ? data.targets : undefined })
                }}
              />
            ))}
            <p>点击随从改数值和关键词，拖动可排序。</p>
          </div>
          <footer>
            <label>
              随机种子{' '}
              <input
                type="number"
                min="0"
                max="4294967295"
                value={data.seed}
                onChange={(e) => change({ seed: +e.target.value })}
              />
            </label>
            <p>
              {data.targets
                ? '演示使用指定敌方目标，切换自由编排后按种子抽取。'
                : '目标按种子随机抽取。'}
            </p>
            <button
              className="gold run"
              disabled={!data.player.length || !data.enemy.length}
              onClick={() => start(data, preset)}
            >
              {dirty ? '应用修改并模拟' : '重新模拟'}
            </button>
          </footer>
        </aside>
        <Player key={rev} battle={battle} />
      </main>
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
