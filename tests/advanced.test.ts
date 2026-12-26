import { it, expect } from 'vitest'
import { type Card, type Effect, simulate, step, createBattle } from '../src/engine'
import { demo } from '../src/content/examples'
import { fixture } from '../src/engine/testing'
const base: Card = { name: '随从', cardId: 'Z', attack: 1, health: 4 }
function allyBuff(target: 'OTHER_ALLIES' | 'RANDOM_ALLY'): Card {
  return {
    ...base,
    effects: [
      {
        kind: 'trigger',
        on: 'BATTLECRY',
        actions: [{ op: 'ADD_STATS', target, duration: 'BATTLE', attack: 1, health: 0 }],
      },
    ],
  }
}
it('其他友方影响除自身外的全体，随机友方只影响一个实例，包含自身且可复现', () => {
  function group(seed: number, target: 'OTHER_ALLIES' | 'RANDOM_ALLY') {
    const f = fixture({ player: [base], enemy: [base], seed, contentVersion: 'test' })
    f.add(base)
    f.add(allyBuff(target))
    return f
  }
  expect(
    group(27, 'OTHER_ALLIES')
      .board()
      .map((m) => m.attack),
  ).toEqual([2, 2, 1])
  const outcomes = [27, 600, 1300].map((seed) => {
    const f = group(seed, 'RANDOM_ALLY')
    const selected = f.log.filter((e) => e.type === 'EFFECT')
    expect(selected).toHaveLength(1)
    expect(f.log).toEqual(group(seed, 'RANDOM_ALLY').log)
    return f.board().map((m) => m.attack)
  })
  expect(outcomes).toEqual([
    [2, 1, 1],
    [1, 2, 1],
    [1, 1, 2],
  ])
})
it('随机友方以触发方为准，己方空场时亡语不选取敌人', () => {
  const f = fixture({
    player: [base],
    enemy: [allyBuff('RANDOM_ALLY')],
    seed: 27,
    contentVersion: 'test',
  })
  expect(f.log.find((e) => e.type === 'EFFECT')?.board.enemy[0].attack).toBe(2)
  const c = allyBuff('RANDOM_ALLY')
  const trigger = c.effects![0]
  if (trigger.kind === 'trigger') trigger.on = 'SELF_DEATH'
  const empty = fixture({ player: [c], enemy: [base], seed: 27, contentVersion: 'test' })
  empty.kill(0)
  expect(empty.log.at(-1)?.message).toContain('无合法目标')
  expect(empty.log.at(-1)?.board.enemy[0].attack).toBe(1)
})
const run = (player: Card[], enemy: Card[]) =>
  simulate({ player, enemy, seed: 29, contentVersion: 'test' })
it('渗透预杀登场后立刻移出，父级亡语和复生完成后再处理后继的死亡队列', () => {
  const chain: Card = {
    ...base,
    keywords: ['复生'],
    effects: [{ kind: 'trigger', on: 'SELF_DEATH', actions: [{ op: 'SUMMON', cardId: 'X' }] }],
  }
  const doomed: Card = {
    ...base,
    cardId: 'B',
    effects: [
      {
        kind: 'trigger',
        on: 'SELF_ENTER',
        actions: [{ op: 'ADD_STATS', target: 'SELF', duration: 'BATTLE', attack: 0, health: 99 }],
      },
    ],
  }
  const s = simulate({
    ...demo(),
    player: [{ ...base, health: 1, keywords: ['剧毒', '渗透'] }],
    enemy: [chain, doomed, base],
    cards: [{ ...base, cardId: 'X' }],
  })
  const index = s.log.findIndex((e) => e.type === 'ENTER' && e.actor?.cardId === 'B')
  expect(s.log[index + 1].type).toBe('DEATH')
  expect(s.board.enemy.map((m) => m.kind)).toEqual(['亡语召唤', '复生', '傀儡更新'])
})
it('相同白板反复互杀并召唤同类，诊断重复状态', () => {
  const x: Card = {
    ...base,
    health: 1,
    effects: [{ kind: 'trigger', on: 'SELF_DEATH', actions: [{ op: 'SUMMON', cardId: 'Z' }] }],
  }
  const s = simulate({ seed: 0, contentVersion: 'test', player: [x], enemy: [x], cards: [x] })
  expect(s.log.at(-1)?.reason).toBe('重复战场状态')
})
it('死亡后普通衍生物的复生没有编排身份', () => {
  const x: Card = { ...base, cardId: 'X', health: 1, keywords: ['复生'] }
  const s = simulate({
    ...demo(),
    player: [
      {
        ...base,
        health: 1,
        effects: [{ kind: 'trigger', on: 'SELF_DEATH', actions: [{ op: 'SUMMON', cardId: 'X' }] }],
      },
    ],
    cards: [x],
  })
  expect(s.log.find((e) => e.kind === '复生')?.actor).toMatchObject({
    orderIndex: null,
    hp: 1,
    keywords: [],
  })
})
it('复生和亡语同时触发时，分别检查每次召唤容量', () => {
  const x: Card = { ...base, cardId: 'X' }
  const s = simulate({
    ...demo(),
    player: [
      {
        ...base,
        health: 1,
        keywords: ['复生'],
        effects: [
          {
            kind: 'trigger',
            on: 'SELF_DEATH',
            actions: [
              { op: 'SUMMON', cardId: 'X' },
              { op: 'SUMMON', cardId: 'X' },
            ],
          },
        ],
      },
      base,
    ],
    cards: [x],
  })
  expect(s.log.find((e) => e.type === 'BLOCKED')).toMatchObject({ kind: '复生', reason: '放不下' })
})
it('同一方的攻击游标跳过死亡者，反击不抢主动次序', () => {
  const s = simulate(demo())
  expect(
    s.log
      .filter((e) => e.type === 'ATTACK' && e.actor?.side === 'player')
      .slice(0, 3)
      .map((e) => e.actor?.instanceId),
  ).toEqual([3, 4, 5])
})
it('亡语效果伤害只渗透一层，后继圣盾静默消耗', () => {
  const bomb: Effect = {
    kind: 'trigger',
    on: 'SELF_DEATH',
    actions: [{ op: 'DAMAGE', target: 'ALL_ENEMIES', amount: 5 }],
  }
  const s = run(
    [{ ...base, attack: 0, health: 1, keywords: ['渗透'], effects: [bomb] }],
    [base, { ...base, keywords: ['圣盾'] }, base],
  )
  expect(s.log.filter((e) => e.type === 'PENDING')).toHaveLength(1)
  expect(s.board.enemy[0]).toMatchObject({ hp: 4, orderIndex: 1, keywords: [] })
})
it('多次渗透累积伤害，即使后继生命归零，前序存活时后继不死亡', () => {
  const s = run(
    [{ ...base, keywords: ['渗透'], health: 2 }],
    [
      { ...base, health: 10 },
      { ...base, health: 2 },
    ],
  )
  expect(s.board.enemy[0].pending?.hp).toBe(0)
  expect(s.log.some((e) => e.dead?.some((m) => m.side === 'enemy'))).toBe(false)
})
it('烈毒被挡不消耗，实际造成伤害时只生效一次', () => {
  const s = run([{ ...base, keywords: ['烈毒'] }], [{ ...base, keywords: ['圣盾'] }, base])
  expect(
    s.log.filter((e) => e.type === 'TURN').map((e) => e.board.player[0]?.keywords),
  ).toMatchObject([['烈毒'], [], [], undefined])
  expect(s.log.flatMap((e) => e.hits ?? []).filter((h) => h.poison)).toHaveLength(1)
})
it('剧毒不会虚构过量伤害，普通伤害保留过量部分', () => {
  const s = run([{ ...base, keywords: ['剧毒'] }], [{ ...base, attack: 8, health: 50 }])
  expect(s.log.find((e) => e.type === 'ATTACK')?.hits).toMatchObject([
    { damage: 8, actual: 4, overkill: 4 },
    { damage: 1, actual: 1, overkill: 0, poison: '剧毒' },
  ])
})
it('无限自我召唤有事件上限，单步终止后不再推进', () => {
  const loop: Card = {
    ...base,
    health: 1,
    effects: [{ kind: 'trigger', on: 'SELF_DEATH', actions: [{ op: 'SUMMON', cardId: 'Z' }] }],
  }
  const s = simulate({
    ...demo(),
    player: [loop],
    enemy: [{ ...base, health: 1000 }],
    cards: [loop],
    limit: 50,
  })
  expect(s.result).toBe('ABORT')
  expect(step(s)).toBeUndefined()
})
it('攻击双方开场效果有合法目标，输入与历史快照保持独立', () => {
  const player: Card = {
    ...base,
    effects: [
      {
        kind: 'trigger',
        on: 'SELF_ENTER',
        actions: [{ op: 'DAMAGE', amount: 1, target: 'RANDOM_ENEMY' }],
      },
    ],
  }
  const s = createBattle({ ...demo(), player: [player], enemy: [base] })
  player.health = 99
  while (!s.result) step(s)
  expect(s.log[0].actor?.hp).toBe(4)
  expect(s.log[2].board.enemy[0].hp).toBe(3)
})
