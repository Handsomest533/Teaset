import { it, expect } from 'vitest'
import {
  createBattle,
  step,
  simulate,
  exportReplay,
  importReplay,
  type Card,
  type Input,
  type Effect,
  type Keyword,
} from '../src/engine'
import { fixture } from '../src/engine/testing'
import { boss, demo, beast, toxic } from '../src/content/examples'

function card(
  name: string,
  attack = 1,
  health = 1,
  keywords: Keyword[] = [],
  effects: Effect[] = [],
): Card {
  return { name, cardId: name, attack, health, keywords, effects }
}
const A = card('A', 1, 1, ['复生']),
  B = card('B', 1, 2),
  C = card('C', 1, 4)
const input = (player: Card[], enemy = [card('靶', 1, 20)]): Input => ({
  seed: 27,
  contentVersion: 'test',
  player,
  enemy,
})
const setup = (...player: Card[]) => fixture(input(player))

it('T01 A 与复生的 A 各自更新出独立的 B、C', () => {
  const f = setup(A, B, C)
  f.kill(0)
  expect(f.names()).toEqual(['B', 'A′'])
  f.kill(1)
  expect(f.names()).toEqual(['B', 'B'])
  const [one, two] = f.board()
  expect(one.instanceId).not.toBe(two.instanceId)
  f.hit(1, 1)
  expect(f.board().map((m) => m.hp)).toEqual([2, 1])
  f.kill(0)
  expect(f.names()).toEqual(['B', 'C'])
  expect(f.board()[0]).toMatchObject({ instanceId: two.instanceId, hp: 1 })
  f.kill(0)
  expect(f.names()).toEqual(['C', 'C'])
  expect(f.board()[0].instanceId).not.toBe(f.board()[1].instanceId)
})
function summons(...ids: string[]): Effect {
  return {
    kind: 'trigger',
    on: 'SELF_DEATH',
    actions: ids.map((cardId) => ({ op: 'SUMMON', cardId })),
  }
}
function tokens(...ids: string[]) {
  return fixture({
    ...input([{ ...A, effects: [summons(...ids)] }, B]),
    cards: ids.map((id) => card(id)),
  })
}
it('T02 更新、亡语、复生按顺序执行，衍生物无后继', () => {
  const f = tokens('X')
  f.kill(0)
  expect(f.names()).toEqual(['B', 'X', 'A′'])
  expect(f.board()[1].orderIndex).toBeNull()
  f.kill(1)
  expect(f.names()).toEqual(['B', 'A′'])
})
it('T03 放不下的复生不补发', () => {
  const f = tokens('X', 'Y')
  f.kill(0)
  expect(f.names()).toEqual(['B', 'X', 'Y'])
  expect(f.log.filter((e) => e.type === 'BLOCKED')).toMatchObject([
    { kind: '复生', cardId: 'A', reason: '放不下', source: 1 },
  ])
  f.kill(2)
  expect(f.names()).toEqual(['B', 'X'])
})
it('T04 只有选入的部件能登场', () => {
  const f = setup(card('3', 3, 3), card('1'))
  expect(f.names()).toEqual(['3'])
  f.kill(0)
  expect(f.names()).toEqual(['1'])
  f.kill(0)
  expect(f.names()).toEqual([])
})
it('T05 读取原编排前序，不查当前左邻', () => {
  const b = card('B', 2, 2, [], [beast])
  for (const [tribe, v] of [
    ['BEAST', 5],
    ['MECH', 2],
  ] as const) {
    const f = setup({ ...A, tribe }, b)
    f.kill(0)
    f.kill(1)
    expect(f.board().map((m) => [m.attack, m.hp])).toEqual([
      [v, v],
      [v, v],
    ])
  }
  expect(setup(b).board()[0].attack).toBe(2)
})
it('T06 光环增减保留自带剧毒', () => {
  const f = setup(card('左', 1, 2, ['剧毒']))
  f.add(card('中', 1, 2, [], [toxic]))
  f.add(C)
  expect(f.board().map((m) => m.keywords.includes('剧毒'))).toEqual([true, false, true])
  f.kill(1)
  expect(f.board().map((m) => m.keywords.includes('剧毒'))).toEqual([true, false])
  expect(f.log.filter((e) => e.type === 'AURA')).toHaveLength(4)
})
it('T07 双方独立循环，随机目标合法，固定种子复现', () => {
  function run() {
    const f = fixture(input([card('我1', 1, 99)], [card('敌1', 1, 99)]))
    for (const i of [2, 3]) {
      f.add(card('我' + i, 1, 99))
      f.add(card('敌' + i, 1, 99), 'enemy')
    }
    for (let i = 0; i < 8; i++) f.turn()
    return f.log.filter((e) => e.type === 'ATTACK')
  }
  const events = run()
  expect(events).toEqual(run())
  expect(events.map((e) => e.actor?.name)).toEqual([
    '敌1',
    '我1',
    '敌2',
    '我2',
    '敌3',
    '我3',
    '敌1',
    '我1',
  ])
  for (const e of events)
    expect(
      e.board[e.actor?.side === 'player' ? 'enemy' : 'player'].some(
        (m) => m.instanceId === e.target,
      ),
    ).toBe(true)
  expect(new Set(events.map((e) => e.target)).size).toBeGreaterThan(2)
})
it('开场战吼召唤后比较在场数量，编排中未登场的后继不计入', () => {
  const call: Effect = {
    kind: 'trigger',
    on: 'BATTLECRY',
    actions: [{ op: 'SUMMON', cardId: 'X' }],
  }
  const leader = card('首领', 1, 9, [], [call])
  const first = (player: Card[], enemy: Card[]) =>
    simulate({ ...input(player, enemy), cards: [card('X')] }).log.find((e) => e.type === 'ATTACK')
      ?.actor?.side
  expect(first([leader], [B, C, A])).toBe('player')
  expect(first([B, C, A], [leader])).toBe('enemy')
  expect(first([leader], [leader])).toBe('enemy')
})
it('阶段内不抢先手，阶段交界人数改变后重新判定，两边游标各自延续', () => {
  const f = setup(card('我1', 1, 50))
  f.turn()
  f.add(card('我2', 1, 50))
  f.turn()
  f.turn()
  f.kill(1)
  f.turn()
  f.turn()
  f.turn()
  expect(f.log.filter((e) => e.type === 'ATTACK').map((e) => e.actor?.name)).toEqual([
    '靶',
    '我1',
    '我2',
    '靶',
    '靶',
    '我1',
  ])
})
it('在场的零攻随从参与人数比较，无法主动攻击时跳过本次机会', () => {
  const f = setup(card('我', 1, 50))
  f.add(card('零攻', 0, 50))
  f.turn()
  expect(f.log.at(-1)?.message).toBe('己方攻击结算完毕')
  const s = simulate(input([card('零攻', 0, 2)], [card('敌', 1, 5)]))
  expect(s.result).toBe('LOSE')
  expect(s.log.filter((e) => e.type === 'ATTACK')).toHaveLength(2)
})
it('T08 同时死亡，先统一移出，更新结清后判胜负', () => {
  const a = card('a'),
    d = card('d')
  const s = simulate(input([a, B], [d]))
  const death = s.log.find((e) => e.type === 'DEATH')!
  expect(death.board).toEqual({ player: [], enemy: [] })
  expect(death.dead?.map((m) => m.side)).toEqual(['enemy', 'player'])
  expect(s.result).toBe('WIN')
  expect(simulate(input([a], [d])).result).toBe('MUTUAL')
})
it('T09 百层完整单步与整场日志相同，承伤5050', () => {
  const data = input([card('挑战者', 100, 5051)], boss())
  const s = createBattle(data)
  while (!s.result) {
    const n = s.log.length
    step(s)
    expect(s.log).toHaveLength(n + 1)
  }
  expect(s.log).toEqual(simulate(data).log)
  const enemies = s.log.filter((e) => e.type === 'ENTER' && e.actor?.side === 'enemy')
  expect(enemies).toHaveLength(100)
  expect(enemies.filter((e) => e.kind === '傀儡更新')).toHaveLength(99)
  expect(enemies.at(-1)?.actor).toMatchObject({ attack: 1, hp: 1 })
  expect(s.board.player[0].hp).toBe(1)
  expect(s.result).toBe('WIN')
})
it('复生后己方下一阶段先攻，守卫保留后攻机会', () => {
  const s = simulate(demo())
  expect(
    s.log
      .filter((e) => e.type === 'ATTACK')
      .slice(0, 6)
      .map((e) => e.actor?.name),
  ).toEqual(['守卫', 'B', 'A′', '守卫', 'B', '守卫'])
  const turns = s.log.filter((e) => e.type === 'TURN')
  expect([1, 3, 5, 6].map((i) => turns[i].board.player.map((m) => m.name + m.hp))).toEqual([
    ['B1', 'A′1'],
    ['B1', 'B1'],
    ['C4', 'C4'],
    ['C3', 'C4'],
  ])
  expect(importReplay(exportReplay(s)).log).toEqual(s.log)
})
it('旧版回放和再次导出的旧战斗仍按敌方固定先手复算', () => {
  const data = demo()
  const old = simulate({ ...data, legacyInitiative: true })
  expect(
    old.log
      .filter((e) => e.type === 'ATTACK')
      .slice(0, 4)
      .map((e) => e.actor?.name),
  ).toEqual(['守卫', 'B', '守卫', 'B'])
  const replay = importReplay(JSON.stringify({ rules: 'teaset-2', input: data, log: old.log }))
  expect(importReplay(exportReplay(replay)).log).toEqual(old.log)
})
it('剧毒渗透 100 与 99，后者正式登场才死亡，98 接替', () => {
  const s = simulate(input([card('刺', 1, 1, ['剧毒', '渗透'])], boss()))
  expect(
    s.log.filter((e) => ['DEATH', 'ENTER', 'PENDING'].includes(e.type)).map((e) => e.type),
  ).toEqual(['ENTER', 'ENTER', 'PENDING', 'DEATH', 'ENTER', 'DEATH', 'ENTER'])
  expect(s.board.enemy[0]).toMatchObject({ attack: 98, hp: 98 })
})
it('被渗透致死的后继登场后仍然更新、亡语、复生', () => {
  const s = simulate({
    ...input([card('刺', 1, 1, ['剧毒', '渗透'])], [B, { ...A, effects: [summons('X')] }, C]),
    cards: [card('X')],
  })
  expect(s.board.enemy.map((m) => m.name)).toEqual(['C', 'X', 'A′'])
  expect(s.log.filter((e) => e.type === 'DEATH')[1].dead?.[0].name).toBe('A')
})
it('渗透只伤及当前分支，下一个部件尚未登场不触发死亡', () => {
  const f = setup(A, B, C)
  f.kill(0)
  f.kill(1)
  f.hit(0, 1, ['渗透'])
  expect(f.names()).toEqual(['B', 'B'])
  f.kill(0)
  f.kill(0)
  expect(f.board().map((m) => m.hp)).toEqual([3, 4])
})
it('烈毒优先消耗于首个受伤目标，未被圣盾挡住的渗透仍能致死', () => {
  const v = card('刺', 1, 1, ['烈毒', '渗透'])
  expect(simulate(input([v], [B, C])).board.enemy[0].hp).toBe(3)
  const s = simulate(input([v], [{ ...B, keywords: ['圣盾'] }, C]))
  expect(s.board.enemy[0]).toMatchObject({ hp: 2, pending: { lethal: true } })
  expect(s.log.filter((e) => e.type === 'DEATH')).toHaveLength(1)
})
it('坚韧只减免被攻击的伤害，奇数向上取整', () => {
  const s = simulate(input([card('盾', 1, 10, ['坚韧'])], [card('敌', 5, 10)]))
  expect(
    s.log
      .filter((e) => e.type === 'TURN')
      .slice(0, 2)
      .map((e) => e.board.player[0].hp),
  ).toEqual([7, 2])
})
it('双方无攻击力是僵局，达到事件上限另列诊断', () => {
  const z = card('z', 0)
  expect(simulate(input([z], [z])).result).toBe('STALEMATE')
  expect(simulate({ ...demo(), limit: 4 }).result).toBe('ABORT')
})
