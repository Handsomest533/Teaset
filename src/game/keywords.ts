import { hasRepair, triggerNames, type Card, type Skill, type View } from '../engine/model'

export type KeywordEntry = {
  name: string
  desc: string
}

export const KEYWORD_LIST: readonly KeywordEntry[] = [
  { name: '战吼', desc: '在随从登场时产生效果。' },
  { name: '亡语', desc: '死亡时产生效果。' },
  { name: '圣盾', desc: '无视该随从受到的第一次伤害。' },
  { name: '复生', desc: '首次被消灭时会复活，并具有1点生命值。' },
  { name: '剧毒', desc: '消灭任何受到该随从伤害的随从。' },
  { name: '烈毒', desc: '消灭第一个受到本随从伤害的随从。' },
  { name: '渗透', desc: '造成伤害时，同时对敌方编排中的下一个傀儡造成等量伤害。' },
  { name: '坚韧', desc: '作为被攻击目标时，受到的伤害减半（向上取整）。' },
  { name: '暴怒', desc: '首次受到伤害并存活后触发一次性效果。' },
  { name: '荣誉消灭', desc: '在主动攻击时造成刚好消灭目标的伤害，即可获得额外效果。' },
  { name: '超杀', desc: '在主动攻击时造成过量伤害，即可获得额外效果。' },
  { name: '修理', desc: '恢复目标1点剩余出战次数（上限为2点）。' },
]

export const KEYWORD_MAP = new Map<string, KeywordEntry>(
  KEYWORD_LIST.map((entry) => [entry.name, entry]),
)

export function extractKeywords(card: Card, view?: View): KeywordEntry[] {
  const found = new Set<string>()
  for (const k of view?.keywords ?? card.keywords ?? []) {
    if (KEYWORD_MAP.has(k)) found.add(k)
  }
  for (const e of card.effects ?? []) {
    if (e.kind === 'aura') {
      if ('double' in e.grant) {
        found.add(e.grant.double === 'BATTLECRY' ? '战吼' : '亡语')
      } else {
        const kw = e.grant.keyword === 'POISONOUS' ? '剧毒' : e.grant.keyword
        if (KEYWORD_MAP.has(kw)) found.add(kw)
      }
      continue
    }
    if (e.on === 'SELF_DEATH') found.add('亡语')
    else if (e.on === 'SELF_ENTER') found.add('战吼')
    else if (e.on in triggerNames) found.add(triggerNames[e.on as Skill])
  }
  if (hasRepair(card)) found.add('修理')
  const desc = card.description ?? ''
  if (desc) {
    for (const entry of KEYWORD_LIST) {
      if (desc.includes(entry.name)) found.add(entry.name)
    }
  }
  return KEYWORD_LIST.filter((entry) => found.has(entry.name))
}
