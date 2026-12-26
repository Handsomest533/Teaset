import { describe, it, expect } from 'vitest'
import { extractKeywords, KEYWORD_LIST } from '../src/game/keywords'
import generated from '../src/content/cards.json'
import type { Card, View } from '../src/engine'

const cards = generated.cards as Card[]
const byId = (id: string) => cards.find((c) => c.cardId === id)!

describe('关键词面板数据提取与文案规范', () => {
  it('全部关键词定义不含中间点 · 且均以句号收尾', () => {
    expect(KEYWORD_LIST.length).toBeGreaterThanOrEqual(12)
    for (const item of KEYWORD_LIST) {
      expect(item.name).not.toContain('·')
      expect(item.desc).not.toContain('·')
      expect(item.desc.endsWith('。')).toBe(true)
    }
  })

  it('按随从自带关键词、效果与描述准确提取关键词，白板返回空数组', () => {
    expect(extractKeywords(byId('008')).map((k) => k.name)).toEqual([]) // 天动说 白板
    expect(extractKeywords(byId('006')).map((k) => k.name)).toEqual([]) // 水果派摩天龙 白板
    expect(extractKeywords(byId('005')).map((k) => k.name)).toEqual(['圣盾', '剧毒']) // 石皮蜥蜴
    expect(extractKeywords(byId('014')).map((k) => k.name)).toEqual(['战吼', '修理']) // 逃脱的鱼人
    expect(extractKeywords(byId('016')).map((k) => k.name)).toEqual(['亡语', '修理']) // 修补匠
    expect(extractKeywords(byId('021')).map((k) => k.name)).toEqual(['亡语', '圣盾', '复生']) // 亡语男爵
    expect(extractKeywords(byId('025')).map((k) => k.name)).toEqual(['圣盾', '复生', '剧毒']) // 毒雾先知
    expect(extractKeywords(byId('027')).map((k) => k.name)).toEqual(['战吼', '圣盾', '复生']) // 共振增幅机
    expect(extractKeywords(byId('031')).map((k) => k.name)).toEqual(['战吼', '圣盾', '复生']) // 群蜂圣盾机（描述含复生）
    expect(cards.some(c => c.cardId === '032')).toBe(false)
  })

  it('战斗中动态获得光环或关键词时同步反映在关键词面板中', () => {
    const sky = byId('008')
    const view: View = {
      instanceId: 1,
      cardId: sky.cardId,
      name: sky.name,
      side: 'player',
      orderIndex: 0,
      attack: 289,
      hp: 576,
      maxHp: 576,
      keywords: ['剧毒', '渗透'],
      auras: [],
      frenzyUsed: false,
      lethal: false,
      kind: '开场',
    }
    expect(extractKeywords(sky, view).map((k) => k.name)).toEqual(['剧毒', '渗透'])
  })
})
