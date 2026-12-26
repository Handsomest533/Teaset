import { z } from 'zod'
import { boss } from '../content/examples'
import {
  cardSchema,
  totalsSchema,
  RULES,
  PREVIOUS_RULES,
  simulate,
  type Card,
  type Input,
  type Result,
  type Event,
  checkReferences,
} from '../engine'
import { draw, FINAL_ROUND, roundSeed, validatePool } from './pool'
import { applyGain } from '../engine/gains'

const partSchema = z.object({
  partId: z.string(),
  card: cardSchema,
  remainingDeployments: z.number().int().min(0).max(2),
})
const setup = z.object({
  enemy: z.string().optional(),
  enemyIndex: z.number().int().min(0).max(2).optional(),
  order: z.array(z.string()),
})
const lock = setup.extend({
  totals: totalsSchema.optional(),
  battleId: z.string(),
  enemy: z.string(),
  player: z.array(cardSchema).min(1),
  enemies: z.array(cardSchema).min(1),
  durability: z.array(z.number().int().min(0).max(2)).optional(),
  seed: z.number().int().nonnegative(),
})
const schema = z.object({
  totals: totalsSchema.optional(),
  rules: z.enum([RULES, PREVIOUS_RULES]),
  seed: z.number().int().min(0).max(4294967295),
  cards: z.array(cardSchema),
  parts: z.array(partSchema).length(9),
  round: z.number().int().min(1).max(FINAL_ROUND),
  draft: setup,
  battle: lock.optional(),
  result: z.enum(['WIN', 'MUTUAL', 'LOSE', 'STALEMATE', 'ABORT']).optional(),
})
export type Run = z.infer<typeof schema>
export type Part = z.infer<typeof partSchema>
export const isBoss = (r: Run) => r.round === FINAL_ROUND
export const total = (r: Run) => r.parts.reduce((n, p) => n + p.remainingDeployments, 0)
export const exhausted = (r: Run) => !isBoss(r) && !total(r)
export const canReplace = (r: Run) => !isBoss(r) && (r.result === 'WIN' || r.result === 'MUTUAL')
export const offers = (r: Run) => (isBoss(r) ? [boss(r.cards)[0]] : draw(r.cards, r.round, r.seed))
export function start(cards: Card[], seed: number): Run {
  validatePool(cards)
  const starters = cards.filter((c) => c.lineup === 'STARTER')
  if (starters.length && starters.length !== 9) throw Error('初始傀儡需要恰好 9 个部件')
  const parts = Array.from({ length: 9 }, (_, i) => {
    const n = i + 1
    return {
      partId: 'base-' + n,
      remainingDeployments: 2,
      card: starters[i] ?? {
        cardId: 'puppet-' + n,
        name: '血骨傀儡',
        attack: n,
        health: n,
        cost: n,
        tribe: 'UNDEAD',
        art: '1.jpg',
      },
    }
  })
  return { rules: RULES, seed, cards, parts, round: 1, draft: { order: [] } }
}
function resolve(r: Run, draft: Run['draft']) {
  const enemy = offers(r).find((c) => c.cardId === draft.enemy)
  if (draft.enemy !== undefined && !enemy) throw Error('当前轮次没有此对手')
  const order = draft.order
  if (new Set(order).size !== order.length) throw Error('部件不可重复出战')
  const player = order.map((partId) => {
    const part = r.parts.find((p) => p.partId === partId)
    if (!part || (!isBoss(r) && !part.remainingDeployments)) throw Error('该部件不能出战')
    return { ...part.card, partId }
  })
  return { enemy, player }
}
export function edit(r: Run, draft: Run['draft']): Run {
  if (r.battle) return r
  resolve(r, draft)
  return { ...r, draft }
}
export function confirm(r: Run): Run {
  if (r.battle) return r
  const { enemy, player } = resolve(r, r.draft)
  if (!enemy || !player.length) throw Error('请选择对手和至少一个部件')
  const { order } = r.draft
  const parts = r.parts.map((p) =>
    !isBoss(r) && order.includes(p.partId)
      ? { ...p, remainingDeployments: p.remainingDeployments - 1 }
      : p,
  )
  return {
    ...r,
    rules: RULES,
    parts,
    battle: {
      totals: r.totals,
      order,
      durability: isBoss(r)
        ? undefined
        : order.map((id) => parts.find((p) => p.partId === id)!.remainingDeployments),
      enemy: enemy.cardId,
      battleId: r.seed + '-' + r.round,
      seed: roundSeed(r.seed, r.round),
      player,
      enemies: isBoss(r) ? boss(r.cards) : [enemy],
    },
  }
}
export function input(r: Run): Input {
  if (!r.battle) throw Error('尚未出战')
  const { player, enemies, seed, durability, totals } = r.battle
  return {
    player,
    enemy: enemies,
    cards: r.cards,
    seed,
    durability,
    totals,
    contentVersion: 'excel-1',
    ...(r.rules === PREVIOUS_RULES ? { legacyInitiative: true as const } : {}),
  }
}
export function settle(r: Run, id: string, result: Result, log?: readonly Event[]): Run {
  if (!r.battle || r.battle.battleId !== id || r.result) return r
  if (result === 'ABORT') return { ...r, result }
  const parts = r.parts.slice()
  const events = log ?? simulate(input(r)).log
  for (const { permanent, repair } of events) {
    const id = permanent?.partId ?? repair?.partId
    if (!id || !r.battle.order.includes(id)) continue
    const i = parts.findIndex((p) => p.partId === id)
    if (i < 0) continue
    if (permanent) parts[i] = { ...parts[i], card: applyGain(parts[i].card, permanent.gain) }
    else if (repair && !isBoss(r))
      parts[i] = {
        ...parts[i],
        remainingDeployments: Math.min(2, parts[i].remainingDeployments + 1),
      }
  }
  const totals = events.at(-1)?.totals
  return { ...r, parts, result, ...(totals ? { totals } : {}) }
}
function advance(r: Run, parts: Part[]): Run {
  const round = r.round + 1
  return {
    ...r,
    round,
    parts,
    battle: undefined,
    result: undefined,
    draft: { order: [], enemy: round === FINAL_ROUND ? boss(r.cards)[0].cardId : undefined },
  }
}
export function nextRound(r: Run, id: string, replace?: string): Run {
  const fight = r.battle
  if (!fight || fight.battleId !== id || !r.result || isBoss(r)) return r
  if (!replace) return advance(r, r.parts)
  if (!canReplace(r) || !fight.order.includes(replace)) throw Error('只能替换本场出战部件')
  return advance(
    r,
    r.parts.map((p) =>
      p.partId !== replace
        ? p
        : { partId: 'won-' + id, card: fight.enemies[0], remainingDeployments: 2 },
    ),
  )
}
export function skip(r: Run, round: number) {
  return exhausted(r) && !r.battle && r.round === round ? advance(r, r.parts) : r
}
export const SAVE_KEY = 'teaset.run.1'
export function restore(raw: string) {
  const r = schema.parse(JSON.parse(raw))
  validatePool(r.cards)
  const defs = new Map(r.cards.map((c) => [c.cardId, c]))
  if (defs.size !== r.cards.length || new Set(r.parts.map((p) => p.partId)).size !== 9)
    throw Error('存档中有重复编号')
  checkReferences(r.cards, defs)
  if (!r.battle) {
    if (r.result) throw Error('存档缺少战斗')
    resolve(r, r.draft)
  } else {
    const result = simulate(input(r)).result
    if (r.result && r.result !== result) throw Error('战斗结果已改变')
  }
  return r
}
