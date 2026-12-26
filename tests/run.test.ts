import { it, expect } from 'vitest'
import {
  start,
  edit,
  confirm,
  total,
  isBoss,
  exhausted,
  skip,
  input,
  settle,
  nextRound,
  restore,
  offers,
  canReplace,
  type Run,
} from '../src/run'
import { validatePool, eligible } from '../src/run/pool'
import { simulate, type Card } from '../src/engine'
import { face } from '../src/game/LiveCard'
import generated from '../src/content/cards.json'
import trialPool from './fixtures/trial-pool.json'
const cards = generated.cards as Card[]
const foe = { cardId: 'foe', name: '火灵', attack: 5, health: 1, weight: 1, inPool: true }
const trial = () =>
  start(
    [
      foe,
      { ...foe, cardId: 'big', attack: 100, health: 110 },
      { ...foe, cardId: 'idle', attack: 0 },
    ],
    27,
  )
function lock(r: Run, order: string[], enemy = 'foe') {
  return confirm(edit(r, { order, enemy }))
}
function end(r: Run) {
  const fight = simulate(input(r))
  return settle(r, r.battle!.battleId, fight.result!)
}
const advance = (r: Run, id?: string) => nextRound(r, r.battle!.battleId, id)
const reload = (r: Run) => restore(JSON.stringify(r))
it('旧存档保留锁定战斗的先手规则，下一战改用人数判定', () => {
  const r = trial()
  r.parts[0].card.keywords = ['复生']
  const old = reload({ ...lock(r, ['base-1', 'base-2'], 'big'), rules: 'teaset-2' })
  expect(input(old).legacyInitiative).toBe(true)
  const next = lock(advance(reload(end(old))), ['base-1', 'base-2'], 'big')
  expect(input(reload(next)).legacyInitiative).toBeUndefined()
  expect(next.rules).toBe('teaset-3')
})
it('T11 未登场也能替换，战败不可领奖', () => {
  const a = end(lock(trial(), ['base-9', 'base-1']))
  expect(a.parts[0].remainingDeployments).toBe(1)
  expect(() => advance(a, 'base-2')).toThrow()
  const b = advance(a, 'base-1')
  expect(b.parts).toHaveLength(9)
  expect(b.parts[0]).toMatchObject({ remainingDeployments: 2, card: foe })
  const c = end(lock(b, ['base-9'], 'big'))
  expect(c.parts[8].remainingDeployments).toBe(0)
  expect(canReplace(c)).toBe(false)
  expect(() => advance(c, 'base-9')).toThrow()
})
it.each([
  [1, 18],
  [2, 17],
  [9, 10],
])('T15 确认 %i 个部件后替换', (n, left) => {
  const a = end(
    lock(
      trial(),
      trial()
        .parts.slice(0, n)
        .map((p) => p.partId),
    ),
  )
  if (n === 1) expect(a.result).toBe('MUTUAL')
  expect(total(advance(a, 'base-1'))).toBe(left)
  expect(total(advance(a))).toBe(18 - n)
})
it('T16 复生和傀儡更新不额外扣次', () => {
  const r = trial()
  r.parts[0].card.keywords = ['复生']
  const a = lock(r, ['base-1', 'base-2', 'base-3'], 'big')
  expect(simulate(input(a)).log.filter((e) => e.kind === '复生').length).toBeGreaterThan(0)
  expect(
    advance(end(a))
      .parts.slice(0, 3)
      .map((p) => p.remainingDeployments),
  ).toEqual([1, 1, 1])
})
it('T17 末次可替换，零次禁选，僵局没有奖励', () => {
  const r = trial()
  r.parts[0].remainingDeployments = 1
  r.parts[1].card.attack = 0
  const a = end(lock(r, ['base-1']))
  expect(advance(a, 'base-1').parts[0].remainingDeployments).toBe(2)
  expect(() => lock(advance(a), ['base-1'])).toThrow()
  const b = end(lock(advance(a), ['base-2'], 'idle'))
  expect(b.result).toBe('STALEMATE')
  expect(total(advance(b))).toBe(15)
  expect(canReplace(b)).toBe(false)
})
it('T18 编排取消、无效名单、重复确认、读档、复算和重复结算', () => {
  const r = trial()
  const a = edit(r, { order: ['base-1'], enemy: 'foe' })
  expect(total(edit(a, { order: [] }))).toBe(18)
  for (const list of [[], ['base-1', 'bogus'], ['base-1', 'base-1']])
    expect(() => lock(r, list)).toThrow()
  const b = confirm(reload(a))
  expect(total(confirm(reload(b)))).toBe(17)
  expect(input(reload(b))).toEqual(input(b))
  const c = advance(reload(end(b)), 'base-1')
  expect(nextRound(c, b.battle!.battleId, 'base-1')).toBe(c)
  expect(total(c)).toBe(18)
})
it('T19 全员耗尽时跳过普通战，决战解禁且不扣次', () => {
  let r = trial()
  for (let i = 0; i < 2; i++)
    r = advance(
      end(
        lock(
          r,
          r.parts.map((p) => p.partId),
        ),
      ),
    )
  expect(exhausted(r)).toBe(true)
  while (!isBoss(r)) r = skip(r, r.round)
  const b = end(
    lock(
      r,
      r.parts.map((p) => p.partId),
      r.draft.enemy,
    ),
  )
  expect(b.battle?.enemies).toHaveLength(100)
  expect(total(b)).toBe(0)
  expect(b.result).toBe('LOSE')
})
it('正式表的轮次、权重、去重、固定种子与缺牌诊断', () => {
  validatePool(cards)
  expect(() => validatePool(cards.map((c) => ({ ...c, rounds: [1], poolFiller: false })))).toThrow(
    '第 2 轮',
  )
  expect(
    eligible(
      [
        { ...foe, rounds: [] },
        { ...foe, weight: 0 },
        { ...foe, inPool: false },
      ],
      1,
    ),
  ).toHaveLength(1)
  for (let i = 1; i <= 9; i++) {
    const r = { ...start(cards, 27), round: i }
    expect(offers(r)).toEqual(offers(reload(r)))
    const available = eligible(cards, i)
    const normal = offers(r).slice(0, available.length)
    expect(offers(r)).toHaveLength(3)
    expect(new Set(normal.map((c) => c.cardId)).size).toBe(Math.min(available.length, 3))
    expect(normal.every((c) => available.includes(c))).toBe(true)
    expect(
      offers(r)
        .slice(available.length)
        .every((c) => c.poolFiller),
    ).toBe(true)
  }
})
it('只补空位，补位牌可重复，选中同名对手后刷新并确认只挑战一只', () => {
  const fill = { ...foe, cardId: 'fill', rounds: [1, 3], poolFiller: true }
  const pool = [fill, { ...foe, rounds: [1, 2] }, { ...foe, cardId: 'other', rounds: [1] }]
  const r = start(pool, 27)
  expect(new Set(offers(r).map((c) => c.cardId)).size).toBe(3)
  expect(offers({ ...r, round: 2 }).map((c) => c.cardId)).toEqual(['foe', 'fill', 'fill'])
  for (const round of [3, 4]) {
    const s = reload(edit({ ...r, round }, { enemy: 'fill', enemyIndex: 2, order: ['base-1'] }))
    expect(offers(s)).toEqual([fill, fill, fill])
    expect(s.draft.enemyIndex).toBe(2)
    expect(confirm(s).battle?.enemies).toEqual([fill])
  }
  expect(() => validatePool([{ ...fill, weight: 0 }])).toThrow('第 1 轮')
  expect(() => validatePool([{ ...fill, inPool: false }])).toThrow('第 1 轮')
})
it('T13 当前范围，从固定试玩卡池连续打九轮，刷新续局、替换、挑战百层终点、重开', () => {
  const cards = trialPool as Card[]
  let r = start(cards, 27)
  for (let i = 1; i <= 9; i++) {
    expect(r.round).toBe(i)
    const choices = offers(r)
    const enemy =
      i === 9
        ? choices.find((c) => c.tribe === r.parts[7].card.tribe)!
        : choices.slice().sort((a, b) => a.health - b.health)[0]
    const parts = r.parts.slice(i - 1, i)
    if (i === 8) parts.push(r.parts[6])
    const battle = end(
      lock(
        r,
        parts.map((p) => p.partId),
        enemy.cardId,
      ),
    )
    if (i >= 8) expect(canReplace(battle), enemy.name).toBe(true)
    r = reload(advance(battle, canReplace(battle) ? parts[0].partId : undefined))
  }
  const b = reload(
    lock(
      r,
      r.parts.slice(7).map((p) => p.partId),
      r.draft.enemy,
    ),
  )
  expect(
    simulate(input(b)).log.filter((e) => e.type === 'ENTER' && e.actor?.side === 'enemy'),
  ).toHaveLength(100)
  expect(reload(end(b)).result).toBe('WIN')
  expect(total(start(cards, 28))).toBe(18)
})
it.each(['P19', 'P20', 'P21', 'P22'])('决战牌 %s 与同族前序能击败百层，单独上阵不能', (id) => {
  const cards = trialPool as Card[]
  const finish = cards.find((c) => c.cardId === id)!
  const ally = cards.find((c) => c.tribe === finish.tribe && c.rounds?.includes(8))!
  const r = { ...start(cards, 27), round: 10 }
  r.parts[0].card = ally
  r.parts[1].card = finish
  expect(end(lock(r, ['base-2'], 'boss-100')).result).toBe('LOSE')
  expect(end(lock(r, ['base-1', 'base-2'], 'boss-100')).result).toBe('WIN')
})
it('实时卡面使用当前状态，圣盾消耗、受伤和身材变化不回读初始值', () => {
  const card = { ...foe, health: 10, keywords: ['圣盾'] as Card['keywords'] }
  const fight = simulate({
    player: [card],
    enemy: [{ ...foe, health: 50 }],
    seed: 27,
    contentVersion: 'x',
  })
  const m = fight.log.filter((e) => e.type === 'ATTACK')[1].board.player[0]
  expect(face(card, m)).toMatchObject({ health: 5, baseHealth: 10, keywords: [] })
  expect(face(card, { ...m, attack: 6, hp: 22, maxHp: 25 })).toMatchObject({
    attack: 6,
    baseAttack: 5,
    health: 22,
    maxHp: 25,
  })
})
