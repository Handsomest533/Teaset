import { it, expect, beforeAll } from 'vitest'
import read from 'read-excel-file/node'
import { existsSync } from 'node:fs'
import { type Book, readSheets, compileBook } from '../src/content/workbook'
import { simulate, exportReplay, importReplay, createBattle, step } from '../src/engine'
import { demo } from '../src/content/examples'
import { enemyGlow, face } from '../src/game/LiveCard'

let book: Book
beforeAll(async () => {
  book = await readSheets((sheet) => read('tests/fixtures/template.xlsx', { sheet }))
})
it('旧表自身登场自动转战吼，新增触发时机复用同一个动作组', () => {
  const b = structuredClone(book)
  for (const [index, name] of ['暴怒', '荣誉消灭', '超杀'].entries()) {
    b.效果.push(['R' + index, name, null, 'T1', 'K1'])
  }
  b.随从[2][5] = '战吼、暴怒、荣誉消灭、超杀'
  b.随从[2][12] = 'E1、R0、R1、R2'
  const card = compileBook(b).cards[1]
  expect(card.effects?.map((e) => e.kind === 'trigger' && e.on)).toEqual([
    'BATTLECRY',
    'FRENZY',
    'HONORABLE_KILL',
    'OVERKILL',
  ])
  b.随从[2][12] = 'E1'
  expect(() => compileBook(b)).toThrow('随从表第 3 行「效果组」暴怒')
})
it('策划当前工作簿通过实际文件与原画校验', async () => {
  const live = await readSheets((sheet) => read('data/游戏配置.xlsx', { sheet }))
  expect(compileBook(live, (p) => existsSync('public/assets/' + p)).cards.length).toBeGreaterThan(0)
})
it('补位卡牌ID只标记指定定义，空白不启用，错误ID定位到配置行', () => {
  const b = structuredClone(book)
  const row = ['补位卡牌ID', 'B']
  b.填写说明.push(row)
  const marked = () =>
    compileBook(b)
      .cards.filter((c) => c.poolFiller)
      .map((c) => c.cardId)
  expect(marked()).toEqual(['B'])
  row[1] = ''
  expect(marked()).toEqual([])
  row[1] = 'missing'
  expect(marked).toThrow('填写说明表第 ' + b.填写说明.length + ' 行「填写方法」')
})
it('效果表引用 T7 时解析为随机友方，单独在场的随从能选到自己', () => {
  const b = structuredClone(book)
  b.目标.push(['T7', '随机友方'])
  b.效果.push(['随机增益', '战吼', null, 'T7', 'K1'])
  b.随从[2][12] = '随机增益'
  const card = compileBook(b).cards[1]
  expect(card.effects?.[0]).toMatchObject({ actions: [{ target: 'RANDOM_ALLY' }] })
  const match = simulate({ ...demo(), player: [card] })
  expect(match.log.find((e) => e.type === 'EFFECT')?.board.player[0]).toMatchObject({
    attack: 4,
    hp: 5,
  })
})
it('工作簿可直接转换并进入战斗，新增行、零权重、空权重和轮次数组', () => {
  const b = structuredClone(book)
  const row = [
    'New',
    '新随从',
    2,
    2,
    '机械',
    '渗透、坚韧',
    '传说',
    null,
    '[1,4]',
    '否',
    0,
    null,
    'E1',
  ]
  b.随从.push(row)
  const last = () => compileBook(b).cards.at(-1)!
  expect(last()).toMatchObject({
    cardId: 'New',
    weight: 0,
    rounds: [1, 4],
    keywords: ['渗透', '坚韧'],
  })
  row[10] = null
  expect(last()).toMatchObject({ rarity: '传说', weightRarity: '传说', weight: 10 })
  const s = simulate({ ...demo(), player: [demo().player[0], last()] })
  expect(s.log.find((e) => e.type === 'EFFECT')?.board.player[0]).toMatchObject({
    attack: 5,
    hp: 5,
  })
})
it('卡图稀有度独立于权重稀有度，手填权重仅改变抽取权重', () => {
  const b = structuredClone(book)
  b.随从.forEach((row, i) =>
    row.splice(6, 1, ...(i ? [row[6], row[6]] : ['卡图稀有度', '权重稀有度'])),
  )
  const row = b.随从[2]
  row[6] = '传说'
  row[7] = '稀有'
  row[11] = null
  const card = () => compileBook(b).cards[1]
  expect(card()).toMatchObject({ rarity: '传说', weightRarity: '稀有', weight: 60 })
  expect(face(card()).rarity).toBe('legendary')
  expect(enemyGlow(card())).toBe('rare')
  expect(enemyGlow({ ...card(), weightRarity: '普通' })).toBeUndefined()
  expect(enemyGlow({ ...card(), weightRarity: undefined })).toBe('legendary')
  row[6] = '普通'
  expect(card()).toMatchObject({ rarity: '普通', weight: 60 })
  row[7] = '传说'
  expect(card()).toMatchObject({ rarity: '普通', weightRarity: '传说', weight: 10 })
  row[11] = 0
  expect(card()).toMatchObject({ weightRarity: '传说', weight: 0 })
  expect(face(card()).rarity).toBe('common')
  expect(enemyGlow(card())).toBe('legendary')
  row[7] = '未知'
  expect(card).toThrow('随从表第 3 行「权重稀有度」')
  row[7] = '普通'
  row[6] = null
  expect(card).toThrow('随从表第 3 行「卡图稀有度」')
})
it.each([
  [0, 'A', '卡牌ID'],
  [2, 'xyz', '攻击'],
  [3, 0, '生命'],
  [5, '未知', '关键词'],
  [7, '../file.jpg', '原画'],
  [8, '[0]', '出现轮次'],
  [11, 'UNKNOWN', '亡语召唤'],
  [12, 'xx', '效果组'],
] as const)('错误定位到行列 %s', (index, value, label) => {
  const b = structuredClone(book)
  b.随从[2][index] = value
  expect(() => compileBook(b)).toThrow('随从表第 3 行「' + label + '」')
})
it('动作参数与效果引用检查', () => {
  const b = structuredClone(book)
  b.动作[1][3] = 'X'
  expect(() => compileBook(b)).toThrow('动作表第 2 行「参数1」')
  b.动作[1][3] = 3
  b.效果[1][3] = 'missing'
  expect(() => compileBook(b)).toThrow('效果表第 2 行「目标ID」')
})
it('复现仅依赖文件内的定义与种子，拒绝被修改的事件', () => {
  const s = createBattle(demo())
  step(s)
  step(s)
  const file = exportReplay(s)
  expect(importReplay(file).log).toEqual(simulate(demo()).log)
  const changed = JSON.parse(file)
  changed.log[0].message = 'oops'
  expect(() => importReplay(JSON.stringify(changed))).toThrow('复算')
})
