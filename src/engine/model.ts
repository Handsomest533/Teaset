import { z } from 'zod'
export const RULES = 'teaset-3'
export const PREVIOUS_RULES = 'teaset-2'
export const triggerNames = {
  BATTLECRY: '战吼',
  FRENZY: '暴怒',
  HONORABLE_KILL: '荣誉消灭',
  OVERKILL: '超杀',
} as const
export const boardTriggerNames = {
  ALLY_DEATH: '友方阵亡时',
  ALLY_SUMMON: '友方召唤时',
  ALLY_REBORN: '友方复生时',
  ALLY_BLOCKED: '友方放不下时',
} as const
export type Skill = keyof typeof triggerNames
export type BoardTrigger = keyof typeof boardTriggerNames
export type Trigger = Skill | 'SELF_DEATH' | BoardTrigger
export const skills = Object.keys(triggerNames) as Skill[]
export const boardTriggers = Object.keys(boardTriggerNames) as BoardTrigger[]
export const auraKeywords = ['剧毒', '渗透', '坚韧'] as const
export type AuraKeyword = (typeof auraKeywords)[number]
export const keywords = ['复生', '剧毒', '烈毒', '坚韧', '渗透', '圣盾'] as const
export const rarities = ['免费', '普通', '稀有', '史诗', '传说'] as const
export const tribeNames: Record<string, string> = {
  BEAST: '野兽',
  MECH: '机械',
  UNDEAD: '亡灵',
  ELEMENTAL: '元素',
}
export type Keyword = (typeof keywords)[number]
export const targetNames = {
  SELF: '自身',
  ADJACENT_ALLIES: '相邻友方',
  ALL_ALLIES: '全部友方',
  OTHER_ALLIES: '其他友方',
  ALL_ENEMIES: '全部敌方',
  RANDOM_ENEMY: '随机敌方',
  RANDOM_ALLY: '随机友方',
  PREVIOUS_IN_ORDER: '上一个随从',
  NEXT_IN_ORDER: '下一个随从',
} as const
const target = z.enum(
  Object.keys(targetNames) as [keyof typeof targetNames, ...(keyof typeof targetNames)[]],
)
const id = z.string().trim().min(1).max(100)
const int = z.number().int().min(-1000000).max(1000000)
const keyword = z.enum(keywords)
export const conditionTargets = {
  PREVIOUS_IN_ORDER: '上一个傀儡',
  NEXT_IN_ORDER: '下一个傀儡',
  ANY_OTHER_ALLY: '其他任意友方随从',
  ALL_OTHER_ALLIES: '其他全部友方随从',
  ANY_ENEMY: '任意敌方随从',
  ALL_ENEMIES: '全部敌方随从',
  SELF: '自身',
  EVENT_SUBJECT: '触发随从',
} as const
export const conditionOps = {
  HAS_TRIBE: '拥有种族',
  HAS_KEYWORD: '拥有关键词',
  ATTACK_GT: '攻击力大于',
  ATTACK_LT: '攻击力小于',
  HEALTH_GT: '生命值大于',
  HEALTH_LT: '生命值小于',
} as const
export const conditionKeywords = [
  ...keywords,
  ...Object.values(triggerNames),
  '亡语',
  '光环',
  '修理',
] as const
export const referenceScopes = [
  '自身',
  '效果目标',
  '触发随从',
  '上一个傀儡',
  '下一个傀儡',
  '全部友方',
  '其他友方',
  '全部敌方',
  '友方编排',
  '敌方编排',
] as const
export const historyScopes = [
  '友方死亡',
  '敌方死亡',
  '友方复生',
  '友方召唤',
  '友方放不下',
  '敌方中毒死亡',
] as const
const filters = z.discriminatedUnion('by', [
  z.strictObject({ by: z.literal('种族'), value: id }),
  z.strictObject({ by: z.literal('关键词'), value: z.enum(conditionKeywords) }),
])
const subjects = z.strictObject({
  ref: id,
  scope: z.enum(referenceScopes),
  filter: filters.optional(),
})
const history = subjects.extend({
  scope: z.enum(historyScopes),
  period: z.enum(['本场', '本局']),
})
const numeric = {
  metric: z.enum(['数量', '攻击力', '生命值', '生命上限']),
  factor: int,
  offset: int,
}
export const numberRefSchema = z.union([
  subjects.extend(numeric),
  history.extend(numeric),
  z.strictObject({
    ref: id,
    ...numeric,
    scope: z.literal('本次伤害'),
    metric: z.enum(['实际伤害', '过量伤害']),
  }),
])
export const keywordRefSchema = subjects.extend({ metric: z.literal('关键词') })
export const tribeRefSchema = subjects.extend({ metric: z.literal('种族') })
export type NumberRef = z.infer<typeof numberRefSchema>
export type Reference =
  NumberRef | z.infer<typeof keywordRefSchema> | z.infer<typeof tribeRefSchema>
export const totalsSchema = z.record(z.string(), z.number().int().nonnegative())
export type Totals = z.infer<typeof totalsSchema>
const conditionTarget = z.enum(Object.keys(conditionTargets) as (keyof typeof conditionTargets)[])
const conditionSchema = z.discriminatedUnion('op', [
  z.strictObject({
    target: conditionTarget,
    op: z.literal('HAS_TRIBE'),
    value: id.or(tribeRefSchema),
  }),
  z.strictObject({
    target: conditionTarget,
    op: z.literal('HAS_KEYWORD'),
    value: z.enum(conditionKeywords).or(keywordRefSchema),
  }),
  z.strictObject({
    target: conditionTarget,
    op: z.enum(['ATTACK_GT', 'ATTACK_LT', 'HEALTH_GT', 'HEALTH_LT']),
    value: z.number().or(numberRefSchema),
  }),
])
export type Condition = z.infer<typeof conditionSchema>
const duration = z.enum(['BATTLE', 'PERMANENT'])
export const actionSchema = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('SUMMON'), cardId: id }),
  z.strictObject({
    op: z.literal('ADD_STATS'),
    target,
    attack: int.or(numberRefSchema),
    health: int.or(numberRefSchema),
    duration,
  }),
  z.strictObject({
    op: z.literal('MULTIPLY_STATS'),
    target,
    stat: z.enum(['ATTACK', 'HEALTH', 'BOTH']),
    factor: int.positive().or(numberRefSchema),
    duration,
  }),
  z.strictObject({
    op: z.literal('DAMAGE'),
    target,
    amount: int.nonnegative().or(numberRefSchema),
  }),
  z.strictObject({ op: z.literal('RESTORE_DURABILITY'), target }),
  z.strictObject({
    op: z.literal('GRANT'),
    target,
    keyword: keyword.or(keywordRefSchema),
    duration: duration.optional(),
  }),
])
const auraSchema = z.union([
  z.strictObject({
    kind: z.literal('aura'),
    zone: z.literal('BOARD'),
    target: z.literal('ADJACENT_ALLIES'),
    grant: z.strictObject({ keyword: z.enum(['剧毒', 'POISONOUS', '渗透', '坚韧']) }),
  }),
  z.strictObject({
    kind: z.literal('aura'),
    zone: z.literal('BOARD'),
    target: z.literal('ALL_ALLIES'),
    grant: z.strictObject({ double: z.enum(['BATTLECRY', 'SELF_DEATH']) }),
  }),
])
export const effectSchema = z.union([
  auraSchema,
  z.strictObject({
    kind: z.literal('trigger'),
    // SELF_ENTER is read only for existing definitions and v1 replay files.
    on: z.enum(['SELF_ENTER', 'SELF_DEATH', ...skills, ...boardTriggers]),
    when: conditionSchema.optional(),
    actions: z.array(actionSchema).min(1).max(100),
  }),
])
export const cardSchema = z.strictObject({
  cardId: id,
  partId: id.optional(),
  name: id,
  attack: int.nonnegative(),
  health: int.positive(),
  tribe: z.string().optional(),
  keywords: z.array(keyword).optional(),
  effects: z.array(effectSchema).max(100).optional(),
  rarity: z.enum(rarities).optional(),
  weightRarity: z.enum(rarities).optional(),
  weight: int.nonnegative().optional(),
  rounds: z.array(int.positive()).optional(),
  inPool: z.boolean().optional(),
  poolFiller: z.boolean().optional(),
  lineup: z.enum(['STARTER', 'BOSS']).optional(),
  cost: int.nonnegative().optional(),
  art: z
    .string()
    .regex(
      /^(?!.*\.\.)[\p{L}\p{N}_-]+(?:\/[\p{L}\p{N}_-]+)*\.(?:png|jpe?g|webp)$/iu,
      '原画须为 assets 下的本地图片',
    )
    .optional(),
  description: z.string().optional(),
  sourceCardId: z.string().optional(),
})
export const inputSchema = z.strictObject({
  player: z.array(cardSchema).min(1).max(500),
  enemy: z.array(cardSchema).min(1).max(500),
  cards: z.array(cardSchema).optional(),
  seed: z.number().int().min(0).max(4294967295),
  contentVersion: id,
  // Only locked battles and replays created before teaset-3 use fixed initiative.
  legacyInitiative: z.literal(true).optional(),
  limit: z.number().int().min(2).max(50000).optional(),
  // Only the demo injects enemy target positions. A missing position falls back to the seed.
  targets: z.array(z.number().int().min(0).max(2)).optional(),
  durability: z.array(z.number().int().min(0).max(2)).optional(),
  totals: totalsSchema.optional(),
})
export type Card = z.infer<typeof cardSchema>
export function hasRepair(card: Pick<Card, 'effects'>) {
  return !!card.effects?.some(
    (e) => e.kind === 'trigger' && e.actions.some((a) => a.op === 'RESTORE_DURABILITY'),
  )
}
export function abilities(c: Card) {
  return skills.filter((on) => c.effects?.some((e) => e.kind === 'trigger' && e.on === on))
}
export type Effect = z.infer<typeof effectSchema>
export type Action = z.infer<typeof actionSchema>
// References are instructions. State changes and permanent gains only carry resolved values.
type Concrete<T> = { [K in keyof T]: Exclude<T[K], Reference> }
export type ResolvedAction = Concrete<Action>
export type Gain = Extract<ResolvedAction, { op: 'ADD_STATS' | 'MULTIPLY_STATS' | 'GRANT' }>
export type Input = z.infer<typeof inputSchema>
export type Side = 'player' | 'enemy'
export type Result = 'WIN' | 'LOSE' | 'MUTUAL' | 'STALEMATE' | 'ABORT'
export type Kind = '开场' | '傀儡更新' | '亡语召唤' | '复生' | '效果召唤'
export type Field<T> = Record<Side, T[]>
export interface Pending {
  hp: number
  lethal: boolean
  shieldLost: boolean
}
export interface View {
  abilities?: Skill[]
  frenzyUsed?: boolean
  instanceId: number
  orderIndex: number | null
  side: Side
  cardId: string
  partId?: string
  name: string
  attack: number
  hp: number
  maxHp: number
  keywords: Keyword[]
  pending?: Pending
  lethal: boolean
  art?: string
  origin?: number
  kind: Kind
  auras: number[]
}
export interface Unit extends View {
  def: Card
  own: Keyword[]
  reborn: boolean
  auraGrants?: { source: number; keyword: AuraKeyword }[]
}
export interface Hit {
  source: number
  target: number
  kind: '攻击' | '反击' | '效果' | '渗透'
  raw: number
  damage: number
  actual: number
  overkill: number
  before: number
  after: number
  blocked: boolean
  poison?: '剧毒' | '烈毒'
  orderIndex: number | null
}
export interface Event {
  seq: number
  type:
    | 'ENTER'
    | 'ATTACK'
    | 'DAMAGE'
    | 'DEATH'
    | 'PENDING'
    | 'BLOCKED'
    | 'AURA'
    | 'CONDITION'
    | 'TRIGGER'
    | 'EFFECT'
    | 'TURN'
    | 'END'
    | 'ABORT'
  message: string
  board: Field<View>
  actor?: View
  source?: number
  target?: number
  cardId?: string
  kind?: Kind
  reason?: string
  dead?: (View & { position: number })[]
  hits?: Hit[]
  result?: Result
  matched?: boolean
  trigger?: Skill | BoardTrigger
  permanent?: { partId: string; gain: Gain }
  repair?: { partId: string; before: number; after: number }
  totals?: Totals
}
export type Flow = Generator<Event, void, unknown>
export const other = (side: Side): Side => (side === 'player' ? 'enemy' : 'player')
export function view({ def, own, reborn, auraGrants, ...m }: Unit): View {
  return {
    ...m,
    keywords: [...m.keywords],
    auras: [...m.auras],
    pending: m.pending && { ...m.pending },
  }
}
export const label = (m: View) => m.name + ' #' + m.instanceId
export function checkReferences(cards: Card[], catalog: Map<string, Card>) {
  for (const c of cards)
    for (const e of c.effects ?? [])
      if (e.kind === 'trigger')
        for (const a of e.actions)
          if (a.op === 'SUMMON' && !catalog.has(a.cardId))
            throw Error(c.cardId + ' 引用未知随从 ' + a.cardId)
}
export function parseInput(raw: unknown) {
  const data = inputSchema.parse(raw)
  const defs = new Map((data.cards ?? []).map((c) => [c.cardId, c]))
  if (defs.size !== data.cards?.length && data.cards) throw Error('卡牌定义 ID 重复')
  checkReferences([...data.player, ...data.enemy, ...defs.values()], defs)
  for (const row of [data.player, data.enemy]) {
    const parts = row.flatMap((c) => (c.partId ? [c.partId] : []))
    if (new Set(parts).size !== parts.length) throw Error('编排不能重复使用部件')
  }
  return data
}
