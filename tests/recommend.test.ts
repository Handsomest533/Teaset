import { describe, it, expect } from 'vitest'
import generated from '../src/content/cards.json'
import { simulate, type Card } from '../src/engine'
import {
  start,
  offers,
  edit,
  confirm,
  input,
  settle,
  nextRound,
  canReplace,
  exhausted,
  skip,
} from '../src/run'
import {
  BUILD_GUIDES,
  findGuide,
  recommendForRoom,
  recommendReplacement,
  recommendBossOrder,
  guideProgress,
} from '../src/game/recommend'

const cards = generated.cards as Card[]
const cardIds = new Set(cards.map((c) => c.cardId))

describe('阵容推荐与大拇指智能替换引擎', () => {
  it('满场超载用摆渡人带出熔炉炮，已耗尽耐久的部件仍可参加决战', () => {
    const guide = findGuide('overflow-cannon')!
    const run = start(cards, 587126100)
    run.round = 10
    run.draft.enemy = offers(run)[0].cardId
    const lineup = ['030', '024', '028', '029', '018', '026', '017', '021']
    lineup.forEach((cardId, i) => {
      run.parts[i] = {
        partId: 'part-' + cardId,
        card: cards.find((c) => c.cardId === cardId)!,
        remainingDeployments: 0,
      }
    })
    const before = JSON.stringify(run)
    const order = recommendBossOrder(run, guide)
    expect(order.slice(0, 2)).toEqual(['part-017', 'part-030'])
    expect(new Set(order).size).toBe(order.length)
    expect(JSON.stringify(run)).toBe(before)
    expect(simulate(input(confirm(edit(run, { enemy: run.draft.enemy, order })))).result).toBe(
      'WIN',
    )
    const reversed = edit(run, { enemy: run.draft.enemy, order: order.slice().reverse() })
    expect(recommendForRoom(reversed, guide)).toMatchObject({
      readyToConfirm: false,
      nextHandPartId: undefined,
    })
    expect(recommendForRoom(reversed, guide).hint).toContain('撤回')
  })

  it('养鱼路线在首轮遇到鱼人时优先收编，拖放过程中保持推荐一致', () => {
    const guide = findGuide('fish-baron')!
    const r = start(cards, 1)
    const adv = recommendForRoom(r, guide)
    expect(adv.enemyCard?.cardId).toBe('014')
    const selected = edit(r, { enemy: '014', order: [] })
    expect(recommendForRoom(selected, guide).order).toEqual(adv.order)
    expect(
      recommendForRoom(edit(selected, { enemy: '014', order: adv.order }), guide).readyToConfirm,
    ).toBe(true)
  })

  it('不建议牺牲唯一核心，普通战不派耐久为零的部件', () => {
    const r = start(cards, 1)
    const g = findGuide('reborn-tide')!
    r.parts[0] = {
      partId: 'baron',
      card: cards.find((c) => c.cardId === '021')!,
      remainingDeployments: 0,
    }
    const rep = recommendReplacement(
      r,
      cards.find((c) => c.cardId === '024')!,
      ['baron'],
      g,
    )
    expect(rep.replacePartId).toBeNull()
    const advice = recommendForRoom(r, g)
    expect(advice.order).not.toContain('baron')
    expect(advice.order.length).toBeGreaterThan(0)
  })

  it('缺少核心时仍给出合法编排，不重复使用同名部件，切换路线不串用提示', () => {
    const r = start(cards, 27)
    r.round = 10
    r.draft.enemy = offers(r)[0].cardId
    for (const [i, id] of ['017', '017', '019', '023', '031', '024'].entries()) {
      r.parts[i] = {
        partId: 'copy-' + i,
        card: cards.find((c) => c.cardId === id)!,
        remainingDeployments: 0,
      }
    }
    for (const guide of BUILD_GUIDES) {
      const order = recommendBossOrder(r, guide)
      expect(order.length).toBeGreaterThan(0)
      expect(new Set(order).size).toBe(order.length)
      expect(recommendForRoom(r, guide).order).toEqual(order)
      expect(() => confirm(edit(r, { enemy: r.draft.enemy, order }))).not.toThrow()
    }
  })

  it('全部推荐阵容均引用有效卡牌且文案不含中点 ·', () => {
    expect(BUILD_GUIDES.length).toBeGreaterThanOrEqual(5)
    for (const g of BUILD_GUIDES) {
      expect(g.name).not.toContain('·')
      expect(g.tag).not.toContain('·')
      expect(g.summary).not.toContain('·')
      for (const id of [...g.lineup, ...g.helpers]) {
        expect(cardIds.has(id)).toBe(true)
      }
      for (const alts of Object.values(g.substitutes ?? {})) {
        for (const id of alts) expect(cardIds.has(id)).toBe(true)
      }
    }
  })

  it('跟踪亡灵毒潮流时，第 1 轮优先推荐核心件并给出最省出战与替换部件', () => {
    const guide = findGuide('reborn-tide')!
    const run = start(cards, 1)
    const choices = offers(run)
    const adv1 = recommendForRoom(run, guide)
    expect(adv1.enemyIndex).toBeDefined()
    expect(choices[adv1.enemyIndex!].cardId).toBe('017') // 渡口摆渡人是核心件
    expect(adv1.hint).not.toContain('·')

    // 选中渡口摆渡人后，推荐最省且能打赢的初始部件（3/3）
    const selected = edit(run, { enemy: '017', enemyIndex: adv1.enemyIndex, order: [] })
    const adv2 = recommendForRoom(selected, guide)
    expect(adv2.order).toEqual(['base-3'])
    expect(adv2.nextHandPartId).toBe('base-3')
    expect(adv2.readyToConfirm).toBe(false)

    // 放上 base-3 后可确认出战
    const ready = edit(selected, { ...selected.draft, order: ['base-3'] })
    const adv3 = recommendForRoom(ready, guide)
    expect(adv3.readyToConfirm).toBe(true)

    // 战后推荐替换 base-3
    const locked = confirm(ready)
    const fight = simulate(input(locked))
    const settled = settle(locked, locked.battle!.battleId, fight.result!, fight.log)
    expect(canReplace(settled)).toBe(true)
    const rep = recommendReplacement(
      settled,
      locked.battle!.enemies[0],
      locked.battle!.order,
      guide,
    )
    expect(rep.replacePartId).toBe('base-3')
  })

  it('双随从出战（毒杀工具 + 白板垫子）战后严格推荐换掉白板而非核心/工具牌', () => {
    const guide = findGuide('steal-baron')!
    const run = start(cards, 1)
    const lizard = cards.find((c) => c.cardId === '005')!
    const sky = cards.find((c) => c.cardId === '008')!
    run.parts[0] = { partId: 'won-lizard', card: lizard, remainingDeployments: 2 }
    const rep = recommendReplacement(run, sky, ['won-lizard', 'base-3'], guide)
    expect(rep.replacePartId).toBe('base-3')

    // 若击败不在跟踪阵容里的无关随从，则推荐放弃替换（null）
    const unrelated = cards.find((c) => c.cardId === '030')!
    const skipRep = recommendReplacement(run, unrelated, ['won-lizard', 'base-3'], guide)
    expect(skipRep.replacePartId).toBeNull()
  })

  it('完全按系统大拇指推荐从第 1 轮打到第 10 轮，能顺利通关百层血骨傀儡', () => {
    const guide = findGuide('reborn-tide')!
    let run = start(cards, 1)
    for (let r = 1; r <= 9; r++) {
      if (exhausted(run)) {
        run = skip(run, r)
        continue
      }
      const adv = recommendForRoom(run, guide)
      const enemy = offers(run)[adv.enemyIndex!]
      const picked = edit(run, { enemy: enemy.cardId, enemyIndex: adv.enemyIndex, order: [] })
      const plan = recommendForRoom(picked, guide)
      // 模拟按“后放先出”逐步把 nextHandPartId 放到桌面
      let cur = picked
      for (let guard = 0; guard < 9; guard++) {
        const stepAdv = recommendForRoom(cur, guide)
        if (!stepAdv.nextHandPartId) break
        cur = edit(cur, { ...cur.draft, order: [stepAdv.nextHandPartId, ...cur.draft.order] })
      }
      expect(cur.draft.order).toEqual(plan.order)
      const locked = confirm(cur)
      const fight = simulate(input(locked))
      const settled = settle(locked, locked.battle!.battleId, fight.result!, fight.log)
      const rep = canReplace(settled)
        ? (recommendReplacement(settled, enemy, locked.battle!.order, guide).replacePartId ??
          undefined)
        : undefined
      run = nextRound(settled, settled.battle!.battleId, rep)
    }

    expect(run.round).toBe(10)
    expect(guideProgress(run, guide).owned).toBeGreaterThanOrEqual(3)
    const bossOrder = recommendBossOrder(run, guide)
    expect(bossOrder.map((id) => run.parts.find((p) => p.partId === id)!.card.cardId)).toEqual([
      '021',
      '017',
      '019',
      '024',
    ])
    const bossLocked = confirm(edit(run, { enemy: run.draft.enemy, order: bossOrder }))
    const bossFight = simulate(input(bossLocked))
    expect(['WIN', 'MUTUAL']).toContain(bossFight.result)
  })
})
