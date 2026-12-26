import { simulate, type Card } from '../engine'
import { confirm, edit, input, isBoss, offers, type Part, type Run } from '../run'

import { starter, keep, wanted, bossCandidates } from './guideStrategy'

export type BuildGuide = {
  id: string
  name: string
  tag: string
  summary: string
  /** Preferred Boss lineup cardIds in battle order (first enters first). */
  lineup: string[]
  /** Optional substitute cardIds for a lineup slot if the primary card wasn't found. */
  substitutes?: Record<string, string[]>
  /** R1-9 enabler / capture / growth helper cardIds. */
  helpers: string[]
  /** If true, Boss lineup stays tight to core cards (avoiding clutter); otherwise append helpers. */
  tightBoss?: boolean
}

export const GUIDE_STORAGE_KEY = 'teaset.guide.1'

export const BUILD_GUIDES: readonly BuildGuide[] = [
  {
    id: 'reborn-tide',
    name: '亡灵毒潮流',
    tag: '短编排',
    summary:
      '亡语男爵留场时，摆渡人和影傀的亡语会触发两次。让带剧毒和渗透的鱼人压轴，优先尝试只上这四张。',
    lineup: ['021', '017', '019', '024'],
    substitutes: { '024': ['023'] },
    helpers: ['023', '020', '005'],
    tightBoss: true,
  },
  {
    id: 'fish-baron',
    name: '机械养鱼流',
    tag: '成长养成',
    summary:
      '让技工留下机械，或让增幅机复生留场，再让逃脱的鱼人登场永久翻倍。决战把养大的鱼人放在影傀后面。',
    lineup: ['021', '017', '019', '014', '024'],
    substitutes: {
      '024': ['023', '022'],
    },
    helpers: ['027', '016', '012', '026', '005', '023'],
    tightBoss: true,
  },
  {
    id: 'steal-baron',
    name: '瑞文偷怪流',
    tag: '以小博大',
    summary:
      '留一次剧毒随从的出战机会，收编天动说或水果派摩天龙。把巨兽放在影傀后面，靠摆渡人的复生带出多个巨兽。',
    lineup: ['021', '017', '019', '008', '024'],
    substitutes: {
      '008': ['006'],
      '024': ['023', '022'],
    },
    helpers: ['005', '023', '006'],
    tightBoss: true,
  },
  {
    id: 'swarm-shield',
    name: '群蜂圣盾复仇流',
    tag: '铺场护盾',
    summary:
      '摆渡人让深渊毒刺鱼人复生。毒刺鱼人把剧毒和渗透交给圣盾机，发条小兵阵亡时为圣盾机续盾并翻倍生命。',
    lineup: ['017', '023', '031', '018', '028', '029', '020', '024'],
    substitutes: {
      '023': ['024', '022'],
    },
    helpers: ['005', '022', '026', '021'],
    tightBoss: false,
  },
  {
    id: 'overflow-cannon',
    name: '满场超载溢出流',
    tag: '溢出连射',
    summary:
      '摆渡人排在熔炉炮前面，复生后再带出一门炮。号手给全队剧毒与渗透，后续机械挤满战场，让熔炉炮连射并续盾。',
    lineup: ['017', '030', '024', '028', '029', '018', '026', '020'],
    substitutes: {
      '024': ['023'],
    },
    helpers: ['021', '023', '005'],
    tightBoss: false,
  },
]

export function findGuide(id: string | null | undefined): BuildGuide | undefined {
  return BUILD_GUIDES.find((g) => g.id === id)
}

export function guideProgress(run: Run, guide: BuildGuide) {
  const ownedIds = new Set(run.parts.map((p) => p.card.cardId))
  const owned = guide.lineup.filter((id) => ownedIds.has(id)).length
  return { owned, total: guide.lineup.length }
}

export type ReplacementAdvice = { replacePartId: string | null; reason: string }
export function recommendReplacement(
  r: Run,
  enemy: Card,
  order: string[],
  g: BuildGuide,
): ReplacementAdvice {
  const score = wanted(r, g, enemy.cardId)
  const weakest = r.parts
    .filter((p) => order.includes(p.partId))
    .sort((a, b) => keep(r, g, a) - keep(r, g, b))[0]
  if (
    !score ||
    !weakest ||
    keep(r, g, weakest) >= score ||
    (!starter(weakest) &&
      g.lineup.includes(weakest.card.cardId) &&
      r.parts.filter((p) => p.card.cardId === weakest.card.cardId).length === 1)
  ) {
    return { replacePartId: null, reason: '保留现有部件，建议放弃替换' }
  }
  return { replacePartId: weakest.partId, reason: '用' + enemy.name + '替换' + weakest.card.name }
}

type Plan = { order: string[]; win: boolean; kills: number; growth: number }
// Only the current encounter is probed. No simulated state enters the save.
function probe(r: Run, enemy: string, order: string[]): Plan {
  const locked = confirm(edit(r, { enemy, order }))
  const battle = simulate(input(locked))
  const win = battle.result === 'WIN' || battle.result === 'MUTUAL'
  let kills = 0,
    growth = 0
  for (const e of battle.log) {
    if (e.dead) kills += e.dead.filter((p) => p.side === 'enemy').length
    if (e.permanent && e.permanent.partId === r.parts.find((p) => p.card.cardId === '014')?.partId)
      growth++
  }
  return { order, win, kills: battle.result === 'ABORT' ? -1 : kills, growth }
}

// Editing a stack reuses the same immutable collection. Discard cached plans on
// replacement, round/seed change, content reload or switching the tracked guide.
const cache = new WeakMap<Part[], { run: Run; guide: BuildGuide; plans: Map<string, Plan> }>()
function cached(r: Run, g: BuildGuide, key: string, compute: () => Plan): Plan {
  let entry = cache.get(r.parts)
  if (
    !entry ||
    entry.guide !== g ||
    entry.run.round !== r.round ||
    entry.run.seed !== r.seed ||
    entry.run.cards !== r.cards ||
    entry.run.totals !== r.totals
  ) {
    entry = { run: r, guide: g, plans: new Map() }
    cache.set(r.parts, entry)
  }
  const hit = entry.plans.get(key)
  if (hit) return hit
  const result = compute()
  entry.plans.set(key, result)
  return result
}

function encounter(r: Run, enemy: Card, g: BuildGuide): Plan {
  return cached(r, g, enemy.cardId, () => {
    const avail = r.parts
      .filter((p) => p.remainingDeployments > 0)
      .sort((a, b) => keep(r, g, a) - keep(r, g, b))
    const low = avail[0],
      bases = avail.filter(starter),
      strong = bases.at(-1)
    const find = (id: string) => avail.find((p) => p.card.cardId === id)
    const fish = find('014'),
      amp = find('027'),
      tinker = find('016')
    const source = avail.find((p) => ['012', '026', '028', '029'].includes(p.card.cardId))
    const poison =
      find('005') ??
      find('023') ??
      find('024') ??
      avail.find((p) => p.card.keywords?.includes('剧毒'))
    const giant = find('008') ?? find('006')
    const seen = new Set<string>()
    let fallback: Plan | undefined
    const attempt = (...parts: (Part | undefined)[]) => {
      const order = [...new Set(parts.flatMap((p) => (p ? [p.partId] : [])))]
      const key = JSON.stringify(order)
      if (!order.length || seen.has(key)) return
      seen.add(key)
      const p = probe(r, enemy.cardId, order)
      if (!fallback || p.kills > fallback.kills || (p.win && !fallback.win)) fallback = p
      return p.win ? p : undefined
    }
    // An unused fish in the roster is not growth. Check the actual permanent
    // gain, and leave a non-core replacement in front of the fish when possible.
    if (g.id === 'fish-baron' && fish && (amp || source)) {
      const spare = avail.find((p) => p !== fish && p !== amp && p !== tinker && p !== source)
      const opts: (Part | undefined)[][] = []
      if (amp) opts.push([tinker, amp, spare, fish], [amp, spare, fish], [amp, fish, spare])
      if (source) opts.push([source, fish, spare])
      for (const option of opts) {
        const p = attempt(...option)
        if (
          p?.growth &&
          (!wanted(r, g, enemy.cardId) || recommendReplacement(r, enemy, p.order, g).replacePartId)
        )
          return p
      }
    }
    if (['006', '008'].includes(enemy.cardId) && poison) {
      const p = attempt(
        poison,
        avail.find((x) => x !== poison && x.card.attack > 0),
      )
      if (p) return p
    }
    // A single small starter is sufficient for most early fights.
    for (const p of bases) {
      if (p.card.attack < enemy.health && p.card.health <= enemy.attack) continue
      const solo = attempt(p)
      if (solo) return solo
    }
    if (enemy.cardId === '031') {
      const p = attempt(giant, find('017'), poison, low, strong, bases.at(-2))
      if (p) return p
    }
    for (const p of [giant, poison, find('031'), fish]) {
      if (!p) continue
      const trial = attempt(
        p,
        avail.find((x) => x !== p),
      )
      if (trial) return trial
    }
    const pair = attempt(strong, low) ?? attempt(strong, bases.at(-2), low)
    if (pair) return pair
    for (const p of avail.filter((p) => !starter(p))) {
      const trial = attempt(p, low)
      if (trial) return trial
    }
    return (
      attempt(find('017'), low, strong, poison, giant, bases.at(-2)) ??
      fallback ?? { order: [], win: false, kills: 0, growth: 0 }
    )
  })
}
export function recommendLineupForEnemy(r: Run, enemyId: string, g: BuildGuide) {
  const target = offers(r).find((c) => c.cardId === enemyId)
  return target && !isBoss(r) ? encounter(r, target, g).order.slice() : []
}

function bossPlan(r: Run, g: BuildGuide) {
  return cached(r, g, 'boss', () => {
    const candidates = bossCandidates(r, g)
    const enemy = offers(r)[0].cardId
    const seen = new Set<string>()
    let best: Plan | undefined
    for (const order of candidates) {
      const key = JSON.stringify(order)
      if (seen.has(key)) continue
      seen.add(key)
      const p = probe(r, enemy, order)
      if (p.win) return p
      if (!best || p.kills > best.kills) best = p
    }
    return best!
  })
}
export function recommendBossOrder(r: Run, g: BuildGuide): string[] {
  return bossPlan(r, g).order.slice()
}

export type RoomAdvice = {
  /** Recommended enemy index in offers(run) to challenge (undefined on Boss round or if none) */
  enemyIndex?: number
  enemyCard?: Card
  /** Recommended full battle order (index 0 enters first; player must stack in reverse) */
  order: string[]
  /** Next single partId the player should drag onto the desk right now */
  nextHandPartId?: string
  /** True when current draft.order already matches the recommended order and enemy is ready */
  readyToConfirm: boolean
  /** Recommended post-battle replacement partId (for hint display before fighting) */
  replacePartId?: string | null
  /** Concise status message (no middle dots) */
  hint: string
}

export function recommendForRoom(r: Run, g: BuildGuide): RoomAdvice {
  const choices = offers(r)
  const selected = r.draft.enemyIndex
  const index =
    selected !== undefined && choices[selected]?.cardId === r.draft.enemy
      ? selected
      : choices.findIndex((c) => c.cardId === r.draft.enemy)
  const boss = isBoss(r)
  if (!boss && index < 0) {
    // Try high-value recruits first. A failed capture is never marked as a win.
    const ranked = choices
      .map((enemy, i) => ({ enemy, i, score: wanted(r, g, enemy.cardId) }))
      .sort((a, b) => b.score - a.score)
    let best: RoomAdvice = { order: [], readyToConfirm: false, hint: '出战次数已用尽' }
    let high = -Infinity
    for (const { enemy, i, score } of ranked) {
      if (high > score * 10 + 5) break
      const p = encounter(r, enemy, g)
      if (!p.order.length) continue
      const rep = p.win ? recommendReplacement(r, enemy, p.order, g).replacePartId : null
      const utility =
        (p.win ? 0 : -10000) + (rep ? score * 10 : 0) + (p.growth ? 5 : 0) - p.order.length
      if (utility <= high) continue
      high = utility
      best = {
        enemyIndex: i,
        enemyCard: enemy,
        order: p.order.slice(),
        readyToConfirm: false,
        replacePartId: rep,
        hint: !p.win
          ? '本轮挑战较难，建议保留关键部件'
          : p.growth
            ? '挑战' + enemy.name + '，培养逃脱的鱼人'
            : rep
              ? '推荐挑战 ' + enemy.name
              : '推荐挑战 ' + enemy.name + '，保留现有部件',
      }
    }
    return best
  }
  const p = boss ? bossPlan(r, g) : encounter(r, choices[index], g)
  const order = p.order.slice()
  const current = r.draft.order
  // The player can remove only the top card. A valid partial stack is a suffix.
  const offset = order.length - current.length
  const aligned = offset >= 0 && current.every((id, i) => order[offset + i] === id)
  const nextHandPartId = aligned && offset > 0 ? order[offset - 1] : undefined
  const next = r.parts.find((a) => a.partId === nextHandPartId)?.card
  const readyToConfirm = aligned && offset === 0 && order.length > 0
  const replacePartId =
    !boss && p.win ? recommendReplacement(r, choices[index], order, g).replacePartId : null
  const hint = !aligned
    ? '顺序有变，撤回最上方部件可恢复推荐编排'
    : next
      ? '建议放入 ' + next.name + ' ' + next.attack + '/' + next.health
      : !order.length
        ? '出战次数已用尽'
        : boss
          ? '推荐编排已完成，可以确认出战'
          : !p.win
            ? '本场挑战较难，可尝试调整编排'
            : replacePartId
              ? '推荐编排已完成，可以确认出战'
              : '可确认出战，战后建议放弃替换'
  return {
    order,
    nextHandPartId,
    readyToConfirm,
    hint,
    ...(boss ? {} : { enemyIndex: index, enemyCard: choices[index], replacePartId }),
  }
}
