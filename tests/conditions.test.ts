import { it, expect, beforeAll } from 'vitest'
import read from 'read-excel-file/node'
import { type Book, compileBook, readSheets } from '../src/content/workbook'
import { fixture } from '../src/engine/testing'
import { type Card, type Condition, importReplay, exportReplay, simulate } from '../src/engine'
import { toxic } from '../src/content/examples'

const base: Card = { cardId: 'x', name: '测试', attack: 2, health: 5 }
function check(when: Condition, on: 'BATTLECRY' | 'FRENZY' | 'SELF_DEATH' = 'BATTLECRY'): Card {
  return {
    ...base,
    effects: [
      {
        kind: 'trigger',
        on,
        when,
        actions: [{ op: 'ADD_STATS', target: 'SELF', attack: 1, health: 0, duration: 'BATTLE' }],
      },
    ],
  }
}
const board = (player: Card[], enemy: Card[] = [base]) => ({
  player,
  enemy,
  seed: 27,
  contentVersion: 'test',
})
it('检查下一个傀儡按原编排，末位和普通召唤物没有后继', () => {
  const c = check({ target: 'NEXT_IN_ORDER', op: 'HAS_KEYWORD', value: '复生' })
  const f = fixture(board([c, { ...base, keywords: ['复生'] }]))
  f.add(c)
  expect(f.board().map((m) => m.attack)).toEqual([3, 2])
  expect(fixture(board([c])).board()[0].attack).toBe(2)
  const battle = simulate(board([c, { ...base, keywords: ['复生'] }]))
  expect(importReplay(exportReplay(battle)).log).toEqual(battle.log)
})
it('其他友方排除自身，任意和全部都需要至少一名有效对象', () => {
  for (const target of ['ANY_OTHER_ALLY', 'ALL_OTHER_ALLIES'] as const) {
    const c = {
      ...check({ target, op: 'HAS_KEYWORD', value: '圣盾' }),
      keywords: ['圣盾'] as Card['keywords'],
    }
    expect(fixture(board([c])).board()[0].attack).toBe(2)
    const f = fixture(board([{ ...base, keywords: ['圣盾'] }]))
    f.add(base)
    f.add(c)
    expect(f.board()[2].attack).toBe(target === 'ANY_OTHER_ALLY' ? 3 : 2)
    const g = fixture(board([{ ...base, keywords: ['圣盾'] }]))
    g.add({ ...c, keywords: [] })
    expect(g.board()[1].attack).toBe(3)
  }
})
it('敌方按触发者阵营判断，严格比较当前值且相等不命中', () => {
  for (const target of ['ANY_ENEMY', 'ALL_ENEMIES'] as const) {
    const c = check({ target, op: 'ATTACK_GT', value: 2 })
    const f = fixture(board([base]))
    f.add({ ...base, attack: 3 })
    f.add(c, 'enemy')
    expect(f.log.at(-1)?.board.enemy[1].attack).toBe(target === 'ANY_ENEMY' ? 3 : 2)
  }
  for (const op of ['ATTACK_LT', 'ATTACK_GT', 'HEALTH_LT', 'HEALTH_GT'] as const) {
    const n = op.startsWith('ATTACK') ? 2 : 5
    for (const diff of [0, 1, -1]) {
      const c = check({ target: 'SELF', op, value: n + diff })
      expect(fixture(board([c])).board()[0].attack).toBe(
        diff === (op.endsWith('LT') ? 1 : -1) ? 3 : 2,
      )
    }
  }
})
it('生命按受伤后的当前值，关键词按光环、触发技和消耗状态判断', () => {
  const wounded = check({ target: 'SELF', op: 'HEALTH_LT', value: 5 }, 'FRENZY')
  const f = fixture(board([wounded]))
  f.hit(0, 1)
  expect(f.board()[0].attack).toBe(3)
  const shield = check({ target: 'SELF', op: 'HAS_KEYWORD', value: '圣盾' }, 'FRENZY')
  const g = fixture(board([{ ...shield, keywords: ['圣盾'] }]))
  g.hit(0, 1)
  g.hit(0, 1)
  expect(g.board()[0].attack).toBe(2)
  const h = fixture(board([{ ...base, effects: [toxic] }]))
  h.add(check({ target: 'SELF', op: 'HAS_KEYWORD', value: '剧毒' }))
  expect(h.board()[1].attack).toBe(3)
  expect(
    fixture(board([check({ target: 'SELF', op: 'HAS_KEYWORD', value: '战吼' })])).board()[0].attack,
  ).toBe(3)
})
it('双方同时死亡后，亡语检查任意与全部敌方均不满足', () => {
  for (const target of ['ANY_ENEMY', 'ALL_ENEMIES'] as const) {
    const c = check({ target, op: 'HEALTH_LT', value: 10 }, 'SELF_DEATH')
    const s = simulate(board([{ ...c, health: 1 }], [{ ...base, health: 1 }]))
    expect(s.log.find((e) => e.type === 'CONDITION')?.matched).toBe(false)
  }
})
let book: Book
beforeAll(async () => {
  book = await readSheets((sheet) => read('tests/fixtures/template.xlsx', { sheet }))
})
it('条件表解析所有范围、关键词和数字，非法参数报出行列', () => {
  const b = structuredClone(book)
  const row = b.条件[1]
  const cond = () => compileBook(b).cards.find((c) => c.cardId === 'H')!.effects![0]
  for (const name of [
    '上一个傀儡',
    '下一个傀儡',
    '自身',
    '其他任意友方随从',
    '其他全部友方随从',
    '任意敌方随从',
    '全部敌方随从',
  ]) {
    row[1] = name
    row[2] = '拥有关键词'
    for (const value of [
      '复生',
      '剧毒',
      '烈毒',
      '坚韧',
      '渗透',
      '圣盾',
      '战吼',
      '暴怒',
      '荣誉消灭',
      '超杀',
      '亡语',
      '光环',
    ]) {
      row[3] = value
      expect(cond()).toMatchObject({ when: { op: 'HAS_KEYWORD', value } })
    }
  }
  row[3] = '错误'
  expect(cond).toThrow('条件表第 2 行「参数」')
  for (const [i, name] of ['攻击力大于', '攻击力小于', '生命值大于', '生命值小于'].entries()) {
    row[2] = name
    row[3] = '0'
    expect(cond()).toMatchObject({
      when: {
        target: 'ALL_ENEMIES',
        op: ['ATTACK_GT', 'ATTACK_LT', 'HEALTH_GT', 'HEALTH_LT'][i],
        value: 0,
      },
    })
    row[3] = '复生'
    expect(cond).toThrow('条件表第 2 行「参数」')
  }
})
