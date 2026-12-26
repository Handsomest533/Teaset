import { it, expect, beforeAll } from 'vitest'
import read from 'read-excel-file/node'
import { type Book, compileBook, readSheets, fields } from '../src/content/workbook'
import {
  type Card,
  type Input,
  type Action,
  type NumberRef,
  type Condition,
  hasRepair,
  simulate,
  importReplay,
  exportReplay,
} from '../src/engine'
import { fixture } from '../src/engine/testing'
import { start, confirm, edit, settle, nextRound, restore, input } from '../src/run'

let book: Book
beforeAll(async () => {
  book = await readSheets((sheet) => read('tests/fixtures/template.xlsx', { sheet }))
  book.动态引用 = [
    fields.动态引用.split(' '),
    ['@前攻', '上一个傀儡', '攻击力'],
    ['@前词', '上一个傀儡', '关键词'],
    ['@本族', '自身', '种族'],
    ['@机械', '友方编排', '数量', '种族', '机械', 2, 1],
    ['@毒', '全部友方', '数量', '关键词', '剧毒'],
  ]
  book.目标.push(['T9', '下一个随从'])
  book.动作.push(
    ['修', 1, '修理'],
    ['仿', 1, '授予关键词', '@前词'],
    ['仿', 2, '增加身材', '@前攻', '@毒'],
    ['仿', 3, '属性值翻X倍', '生命', '@机械'],
  )
  book.条件.push(
    ['同族', '上一个傀儡', '拥有种族', '@本族'],
    ['修过', '上一个傀儡', '拥有关键词', '修理'],
  )
  book.效果.push(
    ['修后', '战吼', null, 'T9', '修'],
    ['模仿', '战吼', '同族', 'T1', '仿'],
    ['看修', '战吼', '修过', 'T1', 'K1'],
  )
  book.随从[1][5] = '修理、剧毒、圣盾'
  book.随从[1][12] = '修后'
  book.随从[2][12] = '模仿、看修'
  for (const row of book.随从.slice(1, 3)) row[4] = '机械'
})
const base: Card = { cardId: 'unit', name: '木人', attack: 2, health: 4 }
const board = (player: Card[], enemy: Card[] = [base], cards: Card[] = []): Input => ({
  player,
  enemy,
  cards,
  seed: 27,
  contentVersion: 'test',
})
const card = (
  actions: Action[],
  on: 'BATTLECRY' | 'SELF_DEATH' | 'FRENZY' | 'OVERKILL' = 'BATTLECRY',
  when?: Condition,
): Card => ({
  ...base,
  effects: [{ kind: 'trigger', on, when, actions }],
})
const buff = (attack: number | NumberRef, health: number | NumberRef = 0): Action => ({
  op: 'ADD_STATS',
  target: 'SELF',
  attack,
  health,
  duration: 'BATTLE',
})
it('Excel 修理可指定堆叠目标，能被检查，同族复制基础关键词，按动作顺序取值', () => {
  const [first, second] = compileBook(book).cards
  expect(hasRepair(first)).toBe(true)
  const f = fixture({
    ...board([
      { ...first, partId: 'a' },
      { ...second, partId: 'b' },
    ]),
    durability: [0, 1],
  })
  expect(f.log.filter((e) => e.repair).map((e) => e.repair)).toEqual([
    { partId: 'b', before: 1, after: 2 },
  ])
  f.kill(0)
  expect(f.board()[0]).toMatchObject({
    attack: first.attack + second.attack + 3,
    hp: (second.health + 1) * 5 + 3,
  })
  expect(f.board()[0].keywords.sort()).toEqual(['剧毒', '圣盾'].sort())
  expect(f.log.filter((e) => e.type === 'CONDITION').map((e) => e.matched)).toEqual([true, true])
  const g = fixture(board([first, { ...second, tribe: 'BEAST' }]))
  g.kill(0)
  expect(g.board()[0].attack).toBe(second.attack + 3)
})
it('按行列拒绝无效引用、错误类型、关键词参数错配和未绑定的修理', () => {
  const b = structuredClone(book)
  b.动作.at(-2)![3] = '@丢失'
  expect(() => compileBook(b)).toThrow('参数1」引用不存在的 ID @丢失')
  b.动作.at(-2)![3] = '@前词'
  expect(() => compileBook(b)).toThrow('需要数值引用')
  b.动作.at(-2)![3] = 0
  b.条件.at(-2)![3] = '@机械'
  expect(() => compileBook(b)).toThrow('需要种族引用')
  b.条件.at(-2)![3] = '机械'
  b.动态引用.at(-1)![4] = '无此关键词'
  expect(() => compileBook(b)).toThrow('动态引用表第 6 行「参数」')
  b.动态引用.at(-1)![4] = '修理'
  b.随从[1][12] = null
  expect(() => compileBook(b)).toThrow('修理需要引用')
})
it('预留编号不入池，已开始填写的卡不能缺字段', () => {
  const b = structuredClone(book)
  b.随从.push(['025', null, null, null, null, null, null, null, '[1,2]', '是'])
  expect(compileBook(b).cards.length).toBe(compileBook(book).cards.length)
  b.随从.at(-1)![1] = '新牌'
  expect(() => compileBook(b)).toThrow('卡图稀有度')
})
it('动态关键词只匹配仍有效的状态，效果目标作为条件参数读取被检查对象', () => {
  const shared: Condition = {
    target: 'ANY_OTHER_ALLY',
    op: 'HAS_KEYWORD',
    value: { ref: '@自身关键词', scope: '自身', metric: '关键词' },
  }
  const observer = {
    ...card([buff(3)], 'BATTLECRY', shared),
    keywords: ['圣盾'] as Card['keywords'],
  }
  const f = fixture(board([{ ...base, keywords: ['圣盾'] }]))
  f.add(observer)
  expect(f.board()[1].attack).toBe(5)
  const g = fixture(board([{ ...base, keywords: ['圣盾'] }]))
  g.hit(0, 1)
  g.add(observer)
  expect(g.board()[1].attack).toBe(2)
  const compare: Condition = {
    target: 'ANY_OTHER_ALLY',
    op: 'HEALTH_GT',
    value: { ref: '@目标攻击', scope: '效果目标', metric: '攻击力', factor: 1, offset: 0 },
  }
  g.add({ ...card([buff(2)], 'BATTLECRY', compare), health: 1 })
  expect(g.board()[2].attack).toBe(4)
})
it('群体动作先读取所有目标，后一条动作能读到本次改变，永久加成保存实数', () => {
  const atk = { ref: '@自身', scope: '自身', metric: '攻击力', factor: 1, offset: 0 } as const
  const user = card([
    {
      op: 'ADD_STATS',
      target: 'ALL_ALLIES',
      attack: atk,
      health: { ...atk, scope: '效果目标' },
      duration: 'PERMANENT',
    },
    buff(atk),
  ])
  const f = fixture(board([{ ...base, attack: 5 }]))
  f.add(user)
  expect(f.board().map((m) => [m.attack, m.hp])).toEqual([
    [7, 9],
    [8, 6],
  ])
  const r = simulate(board([{ ...user, partId: 'base-1' }]))
  expect(r.log.find((e) => e.permanent)?.permanent?.gain).toMatchObject({ attack: 2, health: 2 })
  expect(importReplay(exportReplay(r)).log).toEqual(r.log)
})
it('伤害和超杀引用真实命中，空前序与零倍率不会改写目标', () => {
  const actual = {
    ref: '@实际',
    scope: '本次伤害',
    metric: '实际伤害',
    factor: 1,
    offset: 0,
  } as const
  const f = fixture(board([card([buff(actual)], 'FRENZY')]))
  f.hit(0, 2)
  expect(f.board()[0].attack).toBe(4)
  const k = {
    ...card([buff({ ...actual, metric: '过量伤害' })], 'OVERKILL'),
    attack: 6,
    health: 20,
  }
  const r = simulate(board([k], [{ ...base, attack: 0 }]))
  expect(r.board.player[0].attack).toBe(8)
  const g = fixture(
    board([
      card([
        buff({ ref: '@前', scope: '上一个傀儡', metric: '攻击力', factor: 1, offset: 0 }, 9),
        {
          op: 'MULTIPLY_STATS',
          target: 'SELF',
          stat: 'BOTH',
          duration: 'BATTLE',
          factor: { ref: '@无', scope: '其他友方', metric: '数量', factor: 1, offset: 0 },
        },
        {
          op: 'DAMAGE',
          target: 'ALL_ENEMIES',
          amount: { ref: '@攻', scope: '自身', metric: '攻击力', factor: 1, offset: 0 },
        },
      ]),
    ]),
  )
  expect(g.board()[0]).toMatchObject({ attack: 2, hp: 4 })
  expect(g.log.at(-1)?.board.enemy[0].hp).toBe(2)
})
it('本场死亡先于后继战吼，复生独立计数，毒杀要等渗透对象登场并死亡', () => {
  const dead = {
    ref: '@阵亡',
    scope: '友方死亡',
    metric: '攻击力',
    factor: 1,
    offset: 0,
    period: '本场',
  } as const
  const f = fixture(
    board([
      { ...base, keywords: ['复生'] },
      card([buff(dead, { ...dead, scope: '友方复生', metric: '数量', ref: '@复生' })]),
    ]),
  )
  f.kill(0)
  expect(f.board()[0].attack).toBe(4)
  f.kill(1)
  expect(f.board()[1]).toMatchObject({ attack: 6, hp: 5 })
  const poison = {
    ...dead,
    scope: '敌方中毒死亡',
    metric: '生命值',
    period: '本局',
    ref: '@毒杀',
  } as const
  const s = simulate(
    board(
      [{ ...card([buff(poison)]), keywords: ['剧毒', '渗透'], attack: 1, health: 500 }],
      [
        { ...base, health: 100 },
        { ...base, health: 99 },
      ],
    ),
  )
  expect(s.log.at(-1)?.totals).toEqual({ '@毒杀': 199 })
  expect(s.log.filter((e) => e.type === 'DEATH')).toHaveLength(2)
})
it('本局召唤和满场失败从获得卡牌前累计，读档和复算不会重复写入', () => {
  const count = {
    ref: '@召唤',
    scope: '友方召唤',
    metric: '数量',
    factor: 1,
    offset: 0,
    period: '本局',
    filter: { by: '种族', value: 'MECH' },
  } as const
  const reward = {
    ...card([buff(count, { ...count, ref: '@失败', scope: '友方放不下' })]),
    cardId: 'offer',
    poolFiller: true,
    inPool: true,
    weight: 1,
  }
  const token = { ...base, cardId: 'mech', tribe: 'MECH' }
  const summon: Action = { op: 'SUMMON', cardId: 'mech' }
  const r = start([reward, token], 27)
  r.parts[0].card = { ...card([summon, summon, summon]), attack: 10, health: 10 }
  const lock = (r: ReturnType<typeof start>) =>
    confirm(edit(r, { enemy: 'offer', order: [r.parts[0].partId] }))
  const one = lock(r)
  const battle = simulate(input(one))
  const settled = settle(one, one.battle!.battleId, battle.result!, battle.log)
  expect(settled.totals).toEqual({ '@召唤': 2, '@失败': 1 })
  expect(simulate(input(restore(JSON.stringify(settled)))).log).toEqual(battle.log)
  const two = lock(nextRound(settled, one.battle!.battleId, r.parts[0].partId))
  const g = fixture(input(restore(JSON.stringify(two))))
  expect(g.board()[0]).toMatchObject({ attack: 4, hp: 5 })
  expect(g.log.at(-1)?.board.enemy[0]).toMatchObject({ attack: 2, hp: 4 })
})
