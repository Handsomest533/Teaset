import { it, expect, beforeAll } from 'vitest'
import read from 'read-excel-file/node'
import { compileBook, readSheets, fields, type Book } from '../src/content/workbook'
import { simulate, exportReplay, importReplay, type Card, type Action } from '../src/engine'
import { fixture } from '../src/engine/testing'
import {
  start,
  offers,
  edit,
  confirm,
  settle,
  input,
  nextRound,
  restore,
  type Run,
} from '../src/run'

let book: Book
beforeAll(async () => {
  book = await readSheets((sheet) => read('tests/fixtures/template.xlsx', { sheet }))
  book.填写说明.find((r) => r[0] === '模板版本')![1] = '2'
  book.动作[0].push('持续时间')
  const row = (n: number) => [n, 'start-' + n, '初始' + n, n, n, '机械', null, '普通', '普通']
  book.初始傀儡 = [fields.初始傀儡.split(' '), ...Array.from({ length: 9 }, (_, i) => row(9 - i))]
  book.最终Boss = [
    fields.最终Boss.split(' '),
    [2, 'last', '末位', 1, 1, null, null, '免费', '免费'],
    [1, 'first', '首领', 3, 6, null, '圣盾', '史诗', '传说'],
  ]
  book.动作.push(
    ['new', 1, '属性值翻倍', '攻击', null, '永久获得'],
    ['new', 2, '属性值翻X倍', '生命', 3, null],
  )
  book.效果.push(['new', '战吼', null, 'T1', 'new'])
  book.初始傀儡[1][11] = 'new'
})
const foe: Card = {
  cardId: 'foe',
  attack: 1,
  health: 1,
  name: '敌',
  inPool: true,
  weight: 1,
  poolFiller: true,
}
const reload = (r: Run) => restore(JSON.stringify(r))
const lock = (r: Run) => confirm(edit(r, { order: ['base-1'], enemy: offers(r)[0].cardId }))
it('Excel 两张编排表按顺序生效，初始部件和终点支持效果且不参与抽卡', () => {
  const { cards } = compileBook(book)
  const r = start([...cards, foe], 27)
  expect(r.parts.map((p) => p.card.attack)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9])
  expect(cards.filter((c) => c.lineup).every((c) => !c.inPool)).toBe(true)
  const last = lock({ ...r, round: 9 })
  const final = nextRound(
    settle(last, last.battle!.battleId, simulate(input(last)).result!),
    last.battle!.battleId,
  )
  expect(final.draft.enemy).toBe('first')
  expect(offers(final)[0]).toMatchObject({ name: '首领', keywords: ['圣盾'] })
  const run = reload(confirm(edit(final, { enemy: 'first', order: ['base-9'] })))
  expect(run.battle?.enemies.map((c) => c.cardId)).toEqual(['first', 'last'])
  const b = simulate(input(run))
  expect(b.log.filter((e) => e.type === 'EFFECT').at(-1)?.board.player[0]).toMatchObject({
    attack: 18,
    hp: 27,
    maxHp: 27,
  })
  expect(settle(run, run.battle!.battleId, b.result!).parts[8].card).toMatchObject({
    attack: 18,
    health: 9,
  })
})
it('配表错误可定位，空属性默认攻血，旧表仍能载入', () => {
  const b = structuredClone(book)
  const a = b.动作.at(-1)!
  a[4] = 0
  expect(() => compileBook(b)).toThrow('「参数2」')
  a[4] = 4
  a[3] = null
  a[5] = '永久获得'
  expect(compileBook(b).cards.find((c) => c.cardId === 'start-9')?.effects?.[0]).toMatchObject({
    actions: [{ factor: 2 }, { stat: 'BOTH', factor: 4, duration: 'PERMANENT' }],
  })
  a[2] = '造成伤害'
  expect(() => compileBook(b)).toThrow('「持续时间」')
  b.动作.pop()
  b.最终Boss[1][0] = 4
  expect(() => compileBook(b)).toThrow('最终Boss表第 2 行「顺序」')
  b.最终Boss[1][0] = 2
  b.最终Boss[1][1] = 'start-9'
  expect(() => compileBook(b)).toThrow('最终Boss表第 2 行「卡牌ID」')
  b.初始傀儡.pop()
  expect(() => compileBook(b)).toThrow('恰好 9')
})
it('暴怒翻倍按受伤后的当前生命和上限分别计算', () => {
  const f = fixture({
    player: [
      {
        ...foe,
        attack: 2,
        health: 5,
        effects: [
          {
            kind: 'trigger',
            on: 'FRENZY',
            actions: [
              { op: 'MULTIPLY_STATS', stat: 'BOTH', factor: 2, target: 'SELF', duration: 'BATTLE' },
            ],
          },
        ],
      },
    ],
    enemy: [foe],
    seed: 27,
    contentVersion: 'test',
  })
  f.hit(0, 2)
  expect(f.board()[0]).toMatchObject({ attack: 4, hp: 6, maxHp: 10 })
})
const gain: Action = {
  op: 'ADD_STATS',
  target: 'SELF',
  attack: 2,
  health: 3,
  duration: 'PERMANENT',
}
it('T16 永久加值、倍率及关键词按部件保留，临时身材不写回，刷新回放不重复，替换清除', () => {
  const r = start([foe], 27)
  const original: Card = {
    ...foe,
    cardId: 'one',
    effects: [
      {
        kind: 'trigger',
        on: 'BATTLECRY',
        actions: [
          { ...gain, duration: 'BATTLE' },
          gain,
          { op: 'MULTIPLY_STATS', stat: 'BOTH', target: 'SELF', factor: 3, duration: 'PERMANENT' },
          { op: 'GRANT', keyword: '圣盾', target: 'SELF', duration: 'PERMANENT' },
          { op: 'GRANT', keyword: '剧毒', target: 'SELF' },
        ],
      },
    ],
  }
  r.parts[0].card = r.parts[1].card = original
  const run = reload(lock(r)),
    id = run.battle!.battleId
  const b = simulate(input(run))
  expect(b.log.find((e) => e.type === 'ATTACK')?.board.player[0]).toMatchObject({
    attack: 15,
    hp: 21,
  })
  expect(importReplay(exportReplay(b)).log).toEqual(b.log)
  const done = reload(settle(run, id, b.result!, b.log))
  expect(done.parts[0]).toMatchObject({
    remainingDeployments: 1,
    card: { attack: 9, health: 12, keywords: ['圣盾'] },
  })
  expect(done.parts[1].card.attack).toBe(1)
  expect(done.battle!.player[0].attack).toBe(1)
  expect(settle(done, id, b.result!)).toBe(done)
  expect(reload(nextRound(done, id)).parts[0].card.attack).toBe(9)
  expect(nextRound(done, id, 'base-1').parts[0].card).toEqual(foe)
})
it('复生分支的两次实际触发各计一次，战败也能保留，敌方及普通召唤物不写回', () => {
  const token: Card = {
    ...foe,
    inPool: false,
    cardId: 'token',
    effects: [{ kind: 'trigger', on: 'BATTLECRY', actions: [gain] }],
  }
  const r = start([token, { ...foe, health: 100, attack: 30, effects: token.effects }], 27)
  r.parts[0].card = {
    ...r.parts[0].card,
    keywords: ['复生'],
    effects: [
      { kind: 'trigger', on: 'SELF_DEATH', actions: [gain, { op: 'SUMMON', cardId: 'token' }] },
    ],
  }
  const run = lock(r),
    b = simulate(input(run))
  expect(b.result).toBe('LOSE')
  expect(b.log.filter((e) => e.permanent)).toHaveLength(2)
  const done = settle(run, run.battle!.battleId, b.result!)
  expect(done.parts[0]).toMatchObject({ remainingDeployments: 1, card: { attack: 5, health: 7 } })
  expect(run.parts[0].card.attack).toBe(1)
})
