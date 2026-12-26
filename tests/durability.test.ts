import { expect, it } from 'vitest'
import read from 'read-excel-file/node'
import { compileBook, readSheets } from '../src/content/workbook'
import {
  simulate,
  importReplay,
  exportReplay,
  type Card,
  type Action,
  type Trigger,
} from '../src/engine'
import {
  start,
  edit,
  confirm,
  input,
  settle,
  restore,
  nextRound,
  offers,
  type Run,
} from '../src/run'

const enemy: Card = {
  cardId: 'enemy',
  name: '敌',
  attack: 1,
  health: 1,
  inPool: true,
  weight: 1,
  poolFiller: true,
}
const prev: Action = { op: 'RESTORE_DURABILITY', target: 'PREVIOUS_IN_ORDER' }
const next: Action = { op: 'RESTORE_DURABILITY', target: 'NEXT_IN_ORDER' }
const unit = (actions: Action[], on: Trigger = 'BATTLECRY'): Card => ({
  cardId: 'same',
  name: '甲',
  attack: 5,
  health: 3,
  effects: actions.length ? [{ kind: 'trigger', on, actions }] : [],
})
function fight(team: Card[], health = 1, round = 1) {
  const r = start([{ ...enemy, health }], 27)
  r.round = round
  team.forEach((c, i) => {
    r.parts[i].card = c
    r.parts[i].remainingDeployments = 1
  })
  const order = r.parts.slice(0, team.length).map((p) => p.partId)
  return confirm(edit(r, { order, enemy: offers(r)[0].cardId }))
}
const reload = (r: Run) => restore(JSON.stringify(r))
function finish(r: Run) {
  const s = simulate(input(r))
  return settle(r, r.battle!.battleId, s.result!, s.log)
}
it('T9 可修复未登场的同名部件，刷新、回放和重复结算不额外恢复，替换用新部件', () => {
  const r = reload(fight([unit([next]), unit([])]))
  const s = simulate(input(r))
  expect(s.log.filter((e) => e.type === 'ENTER' && e.actor?.side === 'player')).toHaveLength(1)
  expect(importReplay(exportReplay(s)).log).toEqual(s.log)
  const done = reload(finish(r))
  expect(done.parts.slice(0, 2).map((p) => p.remainingDeployments)).toEqual([0, 1])
  expect(finish(done)).toBe(done)
  const keep = nextRound(done, done.battle!.battleId)
  expect(() => edit(keep, { order: ['base-1'] })).toThrow('不能出战')
  expect(edit(keep, { order: ['base-2'] }).draft.order).toEqual(['base-2'])
  expect(nextRound(done, done.battle!.battleId, 'base-2').parts[1].remainingDeployments).toBe(2)
})
it('T8 取已阵亡的原前序，实际触发可叠加至 2，战败也恢复', () => {
  const r = fight([{ ...unit([]), health: 1 }, unit([prev, prev, prev])], 100)
  const done = finish(r)
  expect(done.result).toBe('LOSE')
  expect(done.parts.slice(0, 2).map((p) => p.remainingDeployments)).toEqual([2, 0])
})
it('首尾无越界，复生和更新沿用原编排，Boss 战不改次数', () => {
  const alone = finish(fight([unit([prev, next])]))
  expect(alone.parts[0].remainingDeployments).toBe(0)
  const first = { ...unit([next], 'SELF_DEATH'), health: 1, keywords: ['复生'] as Card['keywords'] }
  const done = finish(fight([first, unit([])], 100))
  expect(done.parts[1].remainingDeployments).toBe(2)
  expect(finish(fight([unit([next]), unit([])], 1, 10)).parts[1].remainingDeployments).toBe(1)
})
it('堆叠目标预先赋予身材和关键词，前序永久增益按部件保存', () => {
  const a = unit([
    { op: 'ADD_STATS', target: 'NEXT_IN_ORDER', attack: 2, health: 3, duration: 'BATTLE' },
    { op: 'GRANT', target: 'NEXT_IN_ORDER', keyword: '圣盾' },
  ])
  const b = unit([
    {
      op: 'MULTIPLY_STATS',
      target: 'PREVIOUS_IN_ORDER',
      stat: 'ATTACK',
      factor: 2,
      duration: 'PERMANENT',
    },
  ])
  const r = fight([{ ...a, health: 1 }, b], 100)
  const s = simulate(input(r))
  expect(s.log.find((e) => e.type === 'ENTER' && e.actor?.orderIndex === 1)?.actor).toMatchObject({
    attack: 7,
    hp: 6,
    keywords: ['圣盾'],
  })
  expect(finish(r).parts[0].card.attack).toBe(10)
  expect(finish(r).parts[1].card.attack).toBe(5)
})
it('Excel 新目标和恢复耐久度动作可组合，拒绝错填参数', async () => {
  const b = await readSheets((sheet) => read('tests/fixtures/template.xlsx', { sheet }))
  b.目标.push(['T8', '上一个随从'], ['T9', '下一个随从'])
  b.动作.push(['K17', 1, '恢复耐久度', 1, null])
  b.效果.push(['a', '战吼', null, 'T8', 'K17'], ['b', '亡语', null, 'T9', 'K17'])
  b.随从[2][12] = 'a、b'
  expect(compileBook(b).cards[1].effects).toMatchObject([{ actions: [prev] }, { actions: [next] }])
  b.动作.at(-1)![3] = 0
  expect(() => compileBook(b)).toThrow('参数1')
})
