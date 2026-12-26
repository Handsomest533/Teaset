import { expect, it } from 'vitest'
import {
  simulate,
  exportReplay,
  importReplay,
  type Card,
  type Effect,
  type Action,
  type Trigger,
} from '../src/engine'
import { fixture } from '../src/engine/testing'
import { keywordDemo } from '../src/content/examples'

const buff: Action = { op: 'ADD_STATS', target: 'SELF', duration: 'BATTLE', attack: 1, health: 1 }
const effect = (on: Trigger, action: Action = buff): Effect => ({
  kind: 'trigger',
  on,
  actions: [action],
})
const unit = (attack: number, health: number, ...effects: Effect[]): Card => ({
  cardId: 'u',
  name: '兵',
  attack,
  health,
  effects,
})
const kills = [effect('HONORABLE_KILL'), effect('OVERKILL')]
const match = (a: Card, b: Card) =>
  simulate({ enemy: [a], player: [b], seed: 27, contentVersion: 'test' })
it('双方首只登场后各触发一次战吼，敌方先结算，再开始攻击', () => {
  const strike = effect('BATTLECRY', { op: 'DAMAGE', target: 'ALL_ENEMIES', amount: 2 })
  const { log } = match(unit(1, 5, strike), unit(1, 4, effect('BATTLECRY')))
  const cries = log.filter((e) => e.trigger === 'BATTLECRY')
  expect(cries.map((e) => e.actor?.side)).toEqual(['enemy', 'player'])
  expect(cries[1].board.player[0].hp).toBe(2)
  const firstAttack = log.find((e) => e.type === 'ATTACK')!
  expect(firstAttack.actor?.side).toBe('enemy')
  expect(firstAttack.hits?.[0].before).toBe(3)
})
it('敌方开场战吼先击杀己方首只时，跳过阵亡者战吼并正常更新', () => {
  const strike = effect('BATTLECRY', { op: 'DAMAGE', target: 'ALL_ENEMIES', amount: 2 })
  const { log } = simulate({
    enemy: [unit(1, 5, strike)],
    player: [unit(1, 2, effect('BATTLECRY')), unit(1, 4, effect('BATTLECRY'))],
    seed: 27,
    contentVersion: 'test',
  })
  expect(log.filter((e) => e.trigger === 'BATTLECRY').map((e) => e.actor?.kind)).toEqual([
    '开场',
    '傀儡更新',
  ])
  expect(log.find((e) => e.type === 'ATTACK')?.hits?.[0].before).toBe(5)
})
it('暴怒用过后复生，战吼提升生命让新实例再次触发暴怒', () => {
  const f = fixture({
    player: [{ ...unit(1, 4, effect('BATTLECRY'), effect('FRENZY')), keywords: ['复生'] }],
    enemy: [unit(1, 9)],
    seed: 1,
    contentVersion: 'test',
  })
  f.hit(0, 1)
  f.kill(0)
  f.hit(0, 1)
  expect(f.log.filter((e) => e.trigger === 'FRENZY').map((e) => e.source)).toEqual([1, 3])
})
it('旧复现仍保持原有事件条数和战吼结算', () => {
  const s = match(unit(1, 4, effect('BATTLECRY')), unit(1, 4))
  const old = JSON.parse(exportReplay(s))
  old.rules = 'teaset-1'
  old.input.enemy[0].effects[0].on = 'SELF_ENTER'
  const legacy = simulate(old.input)
  old.log = legacy.log
  expect(importReplay(JSON.stringify(old)).log).toEqual(legacy.log)
  expect(legacy.log[2].board.enemy[0].attack).toBe(2)
})
it('战吼、暴怒、荣誉消灭、超杀依次触发，复现结果一致', () => {
  const s = simulate(keywordDemo())
  expect(s.log.filter((e) => e.type === 'TRIGGER').map((e) => e.trigger)).toEqual([
    'BATTLECRY',
    'FRENZY',
    'HONORABLE_KILL',
    'OVERKILL',
  ])
  expect(s.board.player[0]).toMatchObject({ attack: 5, hp: 10 })
  expect(importReplay(exportReplay(s)).log).toEqual(s.log)
})
it('暴怒只在受伤后存活时触发一次，圣盾不消耗机会，复生实例重新计数', () => {
  const f = fixture({
    player: [{ ...unit(1, 6, effect('FRENZY')), keywords: ['圣盾', '复生'] }],
    enemy: [unit(1, 9)],
    seed: 1,
    contentVersion: 'test',
  })
  f.hit(0, 1)
  expect(f.board()[0].attack).toBe(1)
  f.hit(0, 1)
  f.hit(0, 1)
  expect(f.board()[0]).toMatchObject({ attack: 2, hp: 5 })
  f.kill(0)
  expect(f.board()[0].frenzyUsed).toBeFalsy()
})
it('暴怒被剧毒、烈毒、致死伤害和零伤害排除', () => {
  for (const attacker of [
    unit(5, 1),
    unit(0, 1),
    { ...unit(1, 1), keywords: ['烈毒'] as Card['keywords'] },
    { ...unit(1, 1), keywords: ['剧毒'] as Card['keywords'] },
  ]) {
    expect(match(attacker, unit(1, 4, effect('FRENZY'))).log.some((e) => e.trigger === 'FRENZY')).toBe(
      false,
    )
  }
})
it('反击不触发两种消灭，毒杀不能代替数值致死，圣盾不算伤害', () => {
  for (const n of [1, 3])
    expect(match(unit(1, 1), unit(n, 5, ...kills)).log.some((e) => e.trigger)).toBe(false)
  expect(
    match({ ...unit(1, 8, ...kills), keywords: ['剧毒'] }, unit(2, 4)).log.some((e) => e.trigger),
  ).toBe(false)
  expect(
    match(unit(9, 1, ...kills), { ...unit(1, 1), keywords: ['圣盾'] }).log.some((e) => e.trigger),
  ).toBe(false)
})
it('两种消灭按减伤后数值和受击前剩余生命判断，同一击互斥', () => {
  for (const [n, on] of [
    [5, 'HONORABLE_KILL'],
    [7, 'OVERKILL'],
  ] as const) {
    const s = match(unit(n, 8, ...kills), { ...unit(1, 3), keywords: ['坚韧'] })
    expect(s.log.filter((e) => e.type === 'TRIGGER').map((e) => e.trigger)).toEqual([on])
  }
})
it('自身攻击时的效果伤害可触发消灭，已经致死的目标不能重复触发', () => {
  const damage: Action = { op: 'DAMAGE', target: 'ALL_ENEMIES', amount: 2 }
  const s = match(
    unit(1, 4, effect('FRENZY', damage), effect('HONORABLE_KILL', damage), effect('OVERKILL')),
    unit(1, 3),
  )
  expect(s.log.filter((e) => e.type === 'TRIGGER').map((e) => e.trigger)).toEqual([
    'FRENZY',
    'HONORABLE_KILL',
  ])
})
it('复生、亡语召唤、傀儡更新均沿用原战吼时机', () => {
  const token = { ...unit(1, 1, effect('BATTLECRY')), cardId: 'X' }
  const f = fixture({
    player: [
      {
        ...unit(1, 1, effect('BATTLECRY'), effect('SELF_DEATH', { op: 'SUMMON', cardId: 'X' })),
        keywords: ['复生'],
      },
      token,
    ],
    enemy: [unit(1, 3)],
    cards: [token],
    seed: 1,
    contentVersion: 'test',
  })
  f.kill(0)
  expect(f.board().map((m) => m.attack)).toEqual([2, 2, 2])
  expect(f.log.filter((e) => e.trigger === 'BATTLECRY')).toHaveLength(4)
})
it('未登场的渗透伤害不提前触发暴怒或消灭，致死后继不触发战吼', () => {
  const s = simulate({
    player: [unit(5, 9), unit(0, 1, effect('BATTLECRY'), effect('FRENZY'))],
    enemy: [{ ...unit(2, 1, ...kills), keywords: ['渗透'] }],
    seed: 1,
    contentVersion: 'test',
  })
  expect(s.log.some((e) => e.trigger)).toBe(false)
})
