import { it, expect, beforeAll } from 'vitest'
import read from 'read-excel-file/node'
import { type Book, compileBook, readSheets, fields } from '../src/content/workbook'
import {
  simulate,
  exportReplay,
  importReplay,
  type Card,
  type Effect,
  type Input,
} from '../src/engine'
import { fixture } from '../src/engine/testing'
import { face } from '../src/game/LiveCard'
import { start, offers, edit, confirm, input, settle, nextRound, restore, canReplace } from '../src/run'
import generated from '../src/content/cards.json'

const unit = (
  cardId: string,
  name: string,
  attack: number,
  health: number,
  extra: Partial<Card> = {},
): Card => ({ cardId, name, attack, health, ...extra })

const battle = (player: Card[], enemy: Card[], cards: Card[] = [], seed = 27): Input => ({
  player,
  enemy,
  cards,
  seed,
  contentVersion: 'l1-l5-test',
})

it('L1 友方阵亡时：仅通知阵亡时已在场的存活友方，不通知新更新的后继，且支持触发随从筛选与引用', () => {
  const mech = unit('m', '机械兵', 3, 2, { tribe: 'MECH' })
  const beast = unit('b', '野兽兵', 4, 2, { tribe: 'BEAST' })
  const observer = unit('obs', '回收机', 1, 10, {
    effects: [
      {
        kind: 'trigger',
        on: 'ALLY_DEATH',
        when: { target: 'EVENT_SUBJECT', op: 'HAS_TRIBE', value: 'MECH' },
        actions: [
          {
            op: 'ADD_STATS',
            target: 'SELF',
            attack: { ref: '@触发攻', scope: '触发随从', metric: '攻击力', factor: 1, offset: 0 },
            health: 0,
            duration: 'BATTLE',
          },
        ],
      },
    ],
  })
  // observer 在场时，机械兵阵亡触发 (+3 攻)，野兽兵阵亡不满足条件
  const f = fixture(battle([observer], [unit('e', '靶', 1, 50)], [mech, beast]))
  f.add(mech)
  f.add(beast)
  f.kill(1) // 杀机械兵
  expect(f.board().find((u) => u.cardId === 'obs')?.attack).toBe(4)
  f.kill(1) // 杀野兽兵
  expect(f.board().find((u) => u.cardId === 'obs')?.attack).toBe(4)

  // 阵亡后才通过傀儡更新登场的新随从，绝不能蹭到前任的 ALLY_DEATH
  const g = fixture(battle([mech, observer], [unit('e', '靶', 1, 50)]))
  g.kill(0)
  expect(g.board()[0]).toMatchObject({ cardId: 'obs', attack: 1 })
})

it('L1 友方召唤时与友方复生时：按召唤与复生分别触发，开场与傀儡更新不误触', () => {
  const token = unit('tok', '小兵', 1, 1, { tribe: 'MECH' })
  const spawner = unit('sp', '召唤者', 1, 1, {
    keywords: ['复生'],
    effects: [{ kind: 'trigger', on: 'SELF_DEATH', actions: [{ op: 'SUMMON', cardId: 'tok' }] }],
  })
  const watcher = unit('w', '监听者', 1, 10, {
    effects: [
      {
        kind: 'trigger',
        on: 'ALLY_SUMMON',
        actions: [{ op: 'ADD_STATS', target: 'SELF', attack: 2, health: 0, duration: 'BATTLE' }],
      },
      {
        kind: 'trigger',
        on: 'ALLY_REBORN',
        actions: [{ op: 'ADD_STATS', target: 'SELF', attack: 0, health: 5, duration: 'BATTLE' }],
      },
    ],
  })
  const f = fixture(battle([watcher], [unit('e', '靶', 1, 50)], [token, spawner]))
  // 效果召唤 spawner -> 触发 1 次 ALLY_SUMMON (+2/+0)
  f.add(spawner)
  expect(f.board()[0]).toMatchObject({ attack: 3, hp: 10 })
  // 击杀 spawner -> 亡语召唤 token (+2/+0) 且 spawner 复生 (+0/+5)
  f.kill(1)
  expect(f.board()[0]).toMatchObject({ attack: 5, hp: 15 })
})

it('L1 友方放不下时：满场触发逐条结算，每击杀一层敌人后先更新下一层再射下一发', () => {
  const tok = unit('tok', '机械', 1, 1, { tribe: 'MECH' })
  const cannon = unit('c', '过载炮', 0, 10, {
    keywords: ['剧毒'],
    effects: [
      {
        kind: 'trigger',
        on: 'ALLY_BLOCKED',
        actions: [{ op: 'DAMAGE', target: 'RANDOM_ENEMY', amount: 1 }],
      },
    ],
  })
  const filler = unit('f', '双召机', 1, 1, {
    effects: [
      {
        kind: 'trigger',
        on: 'SELF_DEATH',
        actions: [
          { op: 'SUMMON', cardId: 'tok' },
          { op: 'SUMMON', cardId: 'tok' },
        ],
      },
    ],
  })
  const enemies = [1, 2, 3].map((i) => unit('e' + i, '层' + i, 0, 50))
  const f = fixture(battle([cannon], enemies, [tok, filler, unit('s', '站位', 0, 10)]))
  f.add(unit('s', '站位', 0, 10))
  f.add(filler)
  // 满 3 格下击杀 filler，先给空位补上 tok1，再放不下 tok2；改为 filler 自身有后继让 2 次召唤全放不下
  const g = fixture(
    battle([filler, unit('next', '后继', 0, 10)], enemies, [tok, cannon, unit('s', '站位', 0, 10)]),
  )
  g.add(cannon)
  g.add(unit('s', '站位', 0, 10))
  g.kill(0) // filler 死 -> 更新出 next(满3格!) -> 亡语召2个 tok 全放不下 -> 过载炮连射2发，精准毒杀层1与层2，剩下层3！
  expect(g.log.filter((e) => e.type === 'BLOCKED')).toHaveLength(2)
  expect(g.log.filter((e) => e.type === 'DAMAGE')).toHaveLength(2)
  expect(g.log.at(-1)?.board.enemy.map((e) => e.cardId)).toEqual(['e3'])
})

it('L5 相邻光环支持渗透与坚韧，随站位动态生效与撤销，兼容旧剧毒光环', () => {
  const pierceAura = unit('pa', '破潮领主', 0, 10, {
    effects: [{ kind: 'aura', zone: 'BOARD', target: 'ADJACENT_ALLIES', grant: { keyword: '渗透' } }],
  })
  const toughAura = unit('ta', '岩盾信标', 0, 10, {
    effects: [{ kind: 'aura', zone: 'BOARD', target: 'ADJACENT_ALLIES', grant: { keyword: '坚韧' } }],
  })
  const soldier = unit('s', '士兵', 2, 10)
  const f = fixture(battle([soldier], [unit('e', '敌', 1, 50)], [pierceAura, toughAura]))
  f.add(pierceAura)
  expect(f.board()[0].keywords).toContain('渗透')
  f.add(toughAura)
  expect(f.board()[1].keywords).toContain('坚韧')
  expect(f.board()[0].keywords).not.toContain('坚韧')
  f.kill(1) // 移走中间的破潮领主 -> 士兵失去渗透，并立刻与岩盾信标相邻而获得坚韧
  expect(f.board()[0].keywords).not.toContain('渗透')
  expect(f.board()[0].keywords).toContain('坚韧')
})

it('L5 全场光环：双倍战吼与双倍亡语各自翻倍触发，多个同名光环不叠加，光环阵亡后失效', () => {
  const brann = unit('br', '共振增幅机', 0, 10, {
    tribe: 'MECH',
    effects: [{ kind: 'aura', zone: 'BOARD', target: 'ALL_ALLIES', grant: { double: 'BATTLECRY' } }],
  })
  const baron = unit('ba', '亡语男爵', 0, 10, {
    tribe: 'UNDEAD',
    effects: [{ kind: 'aura', zone: 'BOARD', target: 'ALL_ALLIES', grant: { double: 'SELF_DEATH' } }],
  })
  const fish = unit('fish', '逃脱的鱼人', 1, 3, {
    tribe: 'MURLOC',
    effects: [
      {
        kind: 'trigger',
        on: 'BATTLECRY',
        when: { target: 'ANY_OTHER_ALLY', op: 'HAS_TRIBE', value: 'MECH' },
        actions: [{ op: 'MULTIPLY_STATS', target: 'SELF', stat: 'BOTH', factor: 2, duration: 'PERMANENT' }],
      },
    ],
  })
  const f = fixture(battle([brann], [unit('e', '靶', 1, 50)], [brann, fish]))
  f.add(brann) // 两座共振增幅机不叠加到 4 次，仍为 2 次！
  f.add(fish)
  expect(f.board()[2]).toMatchObject({ attack: 4, hp: 12 })

  // 双倍亡语：双生影傀在亡语男爵旁阵亡，使下一只随从翻倍两次（×4）
  const doubler = unit('d', '双生影傀', 1, 1, {
    effects: [
      {
        kind: 'trigger',
        on: 'SELF_DEATH',
        actions: [{ op: 'MULTIPLY_STATS', target: 'NEXT_IN_ORDER', stat: 'BOTH', factor: 2, duration: 'BATTLE' }],
      },
    ],
  })
  const giant = unit('g', '巨怪', 5, 5)
  const g = fixture(battle([doubler, giant], [unit('e', '靶', 1, 50)], [baron]))
  g.add(baron)
  g.kill(0)
  expect(g.board()[1]).toMatchObject({ cardId: 'g', attack: 20, hp: 20 })

  // 亡语男爵同时阵亡时，不再翻倍亡语
  const h = simulate(
    battle(
      [
        unit('b1', '亡语男爵', 0, 1, {
          effects: [{ kind: 'aura', zone: 'BOARD', target: 'ALL_ALLIES', grant: { double: 'SELF_DEATH' } }],
        }),
      ],
      [
        unit('e', '清场敌', 1, 10, {
          effects: [{ kind: 'trigger', on: 'BATTLECRY', actions: [{ op: 'DAMAGE', target: 'ALL_ENEMIES', amount: 5 }] }],
        }),
      ],
    ),
  )
  expect(h.result).toBe('LOSE')
})

it('L1 与 L5 复现一致，且卡面渲染不泄漏光环或旁观触发标签', () => {
  const cannon = unit('c', '过载熔炉炮', 0, 5, {
    keywords: ['圣盾', '复生'],
    description: '每当一个友方随从放不下时，随机对一个敌人造成1点伤害。',
    effects: [
      { kind: 'trigger', on: 'ALLY_BLOCKED', actions: [{ op: 'DAMAGE', target: 'RANDOM_ENEMY', amount: 1 }] },
    ],
  })
  const brann = unit('br', '共振增幅机', 0, 5, {
    keywords: ['圣盾', '复生'],
    description: '你的战吼会触发两次。',
    effects: [{ kind: 'aura', zone: 'BOARD', target: 'ALL_ALLIES', grant: { double: 'BATTLECRY' } }],
  })
  expect(face(cannon).keywords).toEqual(['圣盾', '复生'])
  expect(face(brann).keywords).toEqual(['圣盾', '复生'])
  const s = simulate(
    battle(
      [brann, unit('x', '过渡', 2, 2), unit('y', '战吼兵', 1, 3, { effects: [{ kind: 'trigger', on: 'BATTLECRY', actions: [{ op: 'ADD_STATS', target: 'SELF', attack: 2, health: 2, duration: 'BATTLE' }] }] })],
      [unit('e', '守卫', 10, 20)],
    ),
  )
  expect(importReplay(exportReplay(s)).log).toEqual(s.log)
})

let book: Book
beforeAll(async () => {
  book = await readSheets((sheet) => read('tests/fixtures/template.xlsx', { sheet }))
  book.动态引用 = [
    fields.动态引用.split(' '),
    ['@触发攻', '触发随从', '攻击力'],
  ]
  book.条件.push(['是机械', '触发随从', '拥有种族', '机械'])
  book.动作.push(
    ['渗透环', 1, '授予关键词', '渗透'],
    ['双战吼', 1, '双倍触发', '战吼'],
    ['双亡语', 1, '双倍触发', '亡语'],
    ['吸攻', 1, '增加身材', '@触发攻', 0],
  )
  book.效果.push(
    ['L5渗透', '光环', null, 'T2', '渗透环'],
    ['L5战吼', '光环', null, 'T3', '双战吼'],
    ['L5亡语', '光环', null, 'T3', '双亡语'],
    ['L1阵亡', '友方阵亡时', '是机械', 'T1', '吸攻'],
    ['L1溢出', '友方放不下时', null, 'T6', 'K3'],
  )
})

it('Excel 模板正确编译 L1 旁观触发、触发随从引用与 L5 扩展光环，并拦截非法配置', () => {
  const b = structuredClone(book)
  b.随从[1][12] = 'L5渗透、L5战吼'
  b.随从[2][12] = 'L1阵亡、L1溢出'
  const [c1, c2] = compileBook(b).cards
  expect(c1.effects).toEqual([
    { kind: 'aura', zone: 'BOARD', target: 'ADJACENT_ALLIES', grant: { keyword: '渗透' } },
    { kind: 'aura', zone: 'BOARD', target: 'ALL_ALLIES', grant: { double: 'BATTLECRY' } },
  ] satisfies Effect[])
  expect(c2.effects?.map((e) => e.kind === 'trigger' && e.on)).toEqual([
    'ALLY_DEATH',
    'ALLY_BLOCKED',
  ])

  const badTarget = structuredClone(book)
  badTarget.效果.push(['坏1', '光环', null, 'T2', '双战吼'])
  expect(() => compileBook(badTarget)).toThrow('目标ID」双倍触发光环的目标应为全部友方')

  const badTrigger = structuredClone(book)
  badTrigger.效果.push(['坏2', '战吼', null, 'T3', '双战吼'])
  expect(() => compileBook(badTrigger)).toThrow('双倍触发仅可用于光环效果')

  const badShieldAura = structuredClone(book)
  badShieldAura.动作.push(['盾环', 1, '授予关键词', '圣盾'])
  badShieldAura.效果.push(['坏3', '光环', null, 'T2', '盾环'])
  expect(() => compileBook(badShieldAura)).toThrow('光环仅支持无条件授予相邻友方剧毒、渗透或坚韧')
})

const livePool = generated.cards as Card[]

it('正式卡池含 21 张入池随从，群蜂圣盾机不再具有坚韧，卡面不重复显示关键词', () => {
  expect(livePool).toHaveLength(133)
  expect(livePool.filter(c=>c.inPool)).toHaveLength(21)
  expect(livePool.find(c=>c.cardId==='031')?.keywords).toEqual(['圣盾'])
  expect(livePool.find(c=>c.cardId==='033')?.inPool).toBe(false)
  for (const dropped of ['001', '002', '003', '004', '007', '009', '010', '011','032']) {
    expect(livePool.some((c) => c.cardId === dropped)).toBe(false)
  }
  const added = livePool.filter((c) => Number(c.cardId) >= 17 && Number(c.cardId) <= 33)
  expect(added).toHaveLength(16)
  for (const c of added) {
    const f = face(c)
    expect(f.keywords).not.toContain('光环')
    expect(f.keywords).not.toContain('战吼')
    expect(f.keywords).not.toContain('亡语')
  }
})

type Step = [enemy: string, order: string[], replace?: string]
const fullRuns: { name: string; seed: number; rounds: Step[]; bossOrder: string[]; check?: (log: ReturnType<typeof simulate>['log']) => void }[] = [
  {
    name: 'Seed 1 亡灵毒潮流',
    seed: 1,
    rounds: [
      ['017', ['base-3'], 'base-3'],
      ['017', ['base-4'], 'base-4'],
      ['022', ['base-2'], 'base-2'],
      ['021', ['base-1'], 'base-1'],
      ['023', ['base-5'], 'base-5'],
      ['019', ['base-6'], 'base-6'],
      ['020', ['base-7'], 'base-7'],
      ['024', ['base-8'], 'base-8'],
      ['031', ['won-1-1', 'won-1-5', 'base-9'], 'base-9'],
    ],
    bossOrder: ['won-1-4', 'won-1-2', 'won-1-6', 'won-1-8'],
    check: (log) => expect(log.some(e=>e.hits?.some(hit=>hit.kind==='渗透' && hit.poison))).toBe(true),
  },
  {
    name: 'Seed 5 修补匠 + 机械双战吼养鱼 × 亡灵瑞文分身流',
    seed: 5,
    rounds: [
      ['016', ['base-1'], 'base-1'],
      ['014', ['base-2'], 'base-2'],
      ['019', ['base-3'], 'base-3'],
      ['017', ['base-4'], 'base-4'],
      ['021', ['base-5'], 'base-5'],
      ['023', ['base-6'], 'base-6'],
      ['027', ['base-7'], 'base-7'],
      ['024', ['won-5-1', 'won-5-7', 'base-8', 'won-5-2'], 'base-8'],
      ['031', ['won-5-1', 'won-5-7', 'base-9', 'won-5-2'], 'base-9'],
    ],
    bossOrder: ['won-5-5', 'won-5-4', 'won-5-3', 'won-5-2', 'won-5-8'],
  },
  {
    name: 'Seed 3 满场超载溢出流',
    seed: 3,
    rounds: [
      ['017', ['base-3'], 'base-3'],
      ['026', ['base-5'], 'base-5'],
      ['018', ['base-9', 'base-1'], 'base-1'],
      ['020', ['base-7'], 'base-7'],
      ['021', ['base-2'], 'base-2'],
      ['024', ['base-4'], 'base-4'],
      ['029', ['base-6'], 'base-6'],
      ['030', ['base-8'], 'base-8'],
      ['008', ['won-3-6', 'base-9'], 'base-9'],
    ],
    bossOrder: ['won-3-1', 'won-3-8', 'won-3-6', 'won-3-7', 'won-3-3', 'won-3-2', 'won-3-4', 'won-3-5'],
    check: (log) => expect(log.some((e) => e.trigger === 'ALLY_BLOCKED')).toBe(true),
  },
  {
    name: 'Seed 2 瑞文偷天动说流',
    seed: 2,
    rounds: [
      ['017', ['base-3'], 'base-3'],
      ['022', ['base-2'], 'base-2'],
      ['023', ['base-4'], 'base-4'],
      ['021', ['base-1'], 'base-1'],
      ['026', ['base-5']],
      ['019', ['base-5'], 'base-5'],
      ['029', ['base-6']],
      ['024', ['base-6'], 'base-6'],
      ['008', ['won-2-3', 'base-7'], 'base-7'],
    ],
    bossOrder: ['won-2-4', 'won-2-1', 'won-2-6', 'won-2-9', 'won-2-8'],
  },
  {
    name: 'Seed 16 群蜂圣盾复仇流',
    seed: 16,
    rounds: [
      ['017', ['base-3'], 'base-3'],
      ['017', ['base-4'], 'base-4'],
      ['023', ['base-2'], 'base-2'],
      ['019', ['base-5'], 'base-5'],
      ['018', ['base-9', 'base-8', 'base-1'], 'base-1'],
      ['031', ['won-16-1', 'won-16-3', 'base-6', 'base-9', 'base-8'], 'base-6'],
      ['024', ['base-7'], 'base-7'],
      ['029', ['won-16-3', 'won-16-1'], 'won-16-1'],
      ['008', ['won-16-7', 'won-16-8']],
    ],
    bossOrder: ['won-16-2', 'won-16-3', 'won-16-6', 'won-16-5', 'won-16-8', 'won-16-7'],
    check: (log) => expect(log.filter((e) => e.trigger === 'ALLY_DEATH').length).toBeGreaterThan(5),
  },
]

it.each(fullRuns)('完整 10 轮真实流程验收（正式导出卡库）：$name', ({ seed, rounds, bossOrder, check }) => {
  let run = start(livePool, seed)
  for (let i = 0; i < 9; i++) {
    const [enemy, order, replace] = rounds[i]
    expect(run.round).toBe(i + 1)
    expect(offers(run).some((c) => c.cardId === enemy)).toBe(true)
    const locked = confirm(edit(run, { enemy, order }))
    const fight = simulate(input(locked))
    const settled = settle(locked, locked.battle!.battleId, fight.result!, fight.log)
    if (replace) expect(canReplace(settled)).toBe(true)
    run = restore(JSON.stringify(nextRound(settled, settled.battle!.battleId, replace)))
  }
  expect(run.round).toBe(10)
  // Seed 5 特别校验：逃脱的鱼人经 2 次共振增幅机双战吼永久养到 16/48 且满耐久，且修补匠把共振增幅机修回满耐久
  if (seed === 5) {
    expect(run.parts.find((p) => p.partId === 'won-5-2')).toMatchObject({
      remainingDeployments: 2,
      card: { attack: 16, health: 48 },
    })
    expect(run.parts.find((p) => p.partId === 'won-5-7')).toMatchObject({
      remainingDeployments: 2,
    })
  }
  const finalLocked = confirm(edit(run, { enemy: run.draft.enemy, order: bossOrder }))
  const bossFight = simulate(input(finalLocked))
  expect(['WIN', 'MUTUAL']).toContain(bossFight.result)
  expect(bossFight.log.filter((e) => e.type === 'ENTER' && e.actor?.side === 'enemy')).toHaveLength(100)
  expect(
    bossFight.log.flatMap((e) => e.dead ?? []).filter((d) => d.side === 'enemy'),
  ).toHaveLength(100)
  check?.(bossFight.log)
})

