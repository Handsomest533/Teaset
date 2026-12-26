import {
  actionSchema,
  auraKeywords,
  boardTriggerNames,
  boardTriggers,
  conditionTargets,
  conditionOps,
  conditionKeywords,
  hasRepair,
  historyScopes,
  referenceScopes,
  numberRefSchema,
  keywordRefSchema,
  tribeRefSchema,
  type Reference,
  type NumberRef,
  type Condition,
  cardSchema,
  keywords,
  skills,
  triggerNames,
  tribeNames,
  rarities,
  targetNames,
  type Action,
  type AuraKeyword,
  type Card,
  type Effect,
  type Keyword,
} from '../engine/model'

const lineupFields =
  '顺序 卡牌ID 名称 攻击 生命 种族 关键词 卡图稀有度 权重稀有度 原画 亡语召唤 效果组 费用 描述'
export const fields = {
  随从: '卡牌ID 名称 攻击 生命 种族 关键词 卡图稀有度 权重稀有度 原画 出现轮次 入池 权重 亡语召唤 效果组 费用 描述 原卡ID',
  稀有度: '稀有度 默认权重',
  效果: '效果ID 触发时机 条件ID 目标ID 动作组',
  条件: '条件ID 检查对象 判断 参数',
  目标: '目标ID 选择范围',
  动作: '动作组 顺序 类型 参数1 参数2',
  填写说明: '项目 填写方法',
  初始傀儡: lineupFields,
  最终Boss: lineupFields,
  动态引用: '引用ID 范围 取值 筛选 参数 倍率 偏移 统计周期',
}
type Sheet = keyof typeof fields
export type Book = Record<Sheet, unknown[][]>
export async function readSheets(read: (name: string) => Promise<unknown[][]>) {
  const book = {} as Book
  for (const name of Object.keys(fields) as Sheet[]) {
    const version = String(book.填写说明?.find((row) => row[0] === '模板版本')?.[1])
    if (
      ((name === '初始傀儡' || name === '最终Boss') && !['2', '3'].includes(version)) ||
      (name === '动态引用' && version !== '3')
    ) {
      book[name] = []
      continue
    }
    try {
      book[name] = await read(name)
    } catch {
      throw Error('无法读取「' + name + '」工作表，请检查模板')
    }
  }
  return book
}
class Row {
  constructor(
    readonly sheet: Sheet,
    readonly n: number,
    readonly values: Map<string, unknown>,
  ) {}
  error(field: string, why: string): never {
    throw Error(this.sheet + '表第 ' + this.n + ' 行「' + field + '」' + why)
  }
  get(field: string, required = true) {
    const v = String(this.values.get(field) ?? '').trim()
    if (!v && required) this.error(field, '不能为空')
    return v
  }
  list(field: string) {
    return this.get(field, false)
      .split(/[,，、]/)
      .map((x) => x.trim())
      .filter(Boolean)
  }
  num(field: string, min = 0) {
    const v = this.get(field)
    if (!/^-?\d+$/.test(v) || Number(v) < min || Number(v) > 1000000)
      this.error(field, '需要 ' + min + ' 至 1000000 的整数')
    return Number(v)
  }
  choice<T extends string>(field: string, options: readonly T[]): T {
    const v = this.get(field) as T
    if (!options.includes(v)) this.error(field, '仅支持 ' + options.join('、'))
    return v
  }
  ref<T>(field: string, dict: Map<string, T>, id = this.get(field)): T {
    if (!dict.has(id)) this.error(field, '引用不存在的 ID ' + id)
    return dict.get(id)!
  }
}
function rows(book: Book, sheet: Sheet) {
  const [header, ...data] = book[sheet]
  const keys = header?.map((k) => String(k).trim()) ?? []
  const columns = keys.map((_, i) => i)
  // Old workbooks use one rarity for both the card face and encounter pool.
  const oldRarity = keys.indexOf('稀有度')
  if (
    sheet === '随从' &&
    oldRarity >= 0 &&
    !keys.includes('卡图稀有度') &&
    !keys.includes('权重稀有度')
  ) {
    if (keys.lastIndexOf('稀有度') !== oldRarity) throw Error('随从表第 1 行重复字段「稀有度」')
    keys[oldRarity] = '卡图稀有度'
    keys.push('权重稀有度')
    columns.push(oldRarity)
  }
  for (const k of fields[sheet].split(' '))
    if (keys.filter((x) => x === k).length !== 1)
      throw Error(sheet + '表第 1 行缺失或重复字段「' + k + '」')
  return data.flatMap((v, i) =>
    v.some((x) => x != null && String(x).trim())
      ? [new Row(sheet, i + 2, new Map(keys.map((k, j) => [k, v[columns[j]]])))]
      : [],
  )
}
function keyed(book: Book, sheet: Sheet) {
  const result = new Map<string, Row>()
  const seen = new Set<string>()
  const field = fields[sheet].split(' ')[0]
  for (const r of rows(book, sheet)) {
    const id = r.get(field)
    if (seen.has(id) || /[,，、]/.test(id)) r.error(field, '重复或含分隔符 ' + id)
    seen.add(id)
    // A reserved card number may already have the default encounter settings filled in.
    if (
      sheet === '随从' &&
      ![...r.values].some(
        ([key, v]) => !['卡牌ID', '出现轮次', '入池'].includes(key) && String(v ?? '').trim(),
      )
    )
      continue
    result.set(id, r)
  }
  return result
}
const tribeCodes = new Map(Object.entries(tribeNames).map(([id, name]) => [name, id]))
export const tribe = (v: string) => tribeCodes.get(v) ?? v
type Target = keyof typeof targetNames
type Refs = Map<string, Reference>
function parseReferences(book: Book) {
  const refs: Refs = new Map()
  if (!book.动态引用?.length) return refs
  for (const [ref, r] of keyed(book, '动态引用')) {
    if (!/^@[^@\s]{1,99}$/.test(ref)) r.error('引用ID', '请以 @ 开头，如 @自身攻击')
    const scope = r.choice('范围', [...referenceScopes, ...historyScopes, '本次伤害'] as const)
    const by = r.get('筛选', false)
    if (by === '种族' && (r.get('参数').startsWith('@') || r.get('参数').length > 100))
      r.error('参数', '请填写种族名，最多 100 字')
    const filter = by
      ? {
          by: r.choice('筛选', ['关键词', '种族'] as const),
          value: by === '关键词' ? r.choice('参数', conditionKeywords) : tribe(r.get('参数')),
        }
      : undefined
    if (!filter && r.get('参数', false)) r.error('参数', '请先选择筛选方式')
    const history = historyScopes.some((s) => scope === s)
    const metric =
      scope === '本次伤害'
        ? r.choice('取值', ['实际伤害', '过量伤害'] as const)
        : r.choice('取值', ['数量', '攻击力', '生命值', '生命上限', '关键词', '种族'] as const)
    if (scope === '本次伤害' && filter) r.error('筛选', '本次伤害不支持筛选')
    if (!history && r.get('统计周期', false))
      r.error('统计周期', '只用于死亡、复生、召唤和放不下的记录')
    const base = { ref, scope, ...(filter ? { filter } : {}) }
    if (metric === '关键词' || metric === '种族') {
      if (history) r.error('取值', '历史记录只能统计数量或攻血')
      for (const k of ['倍率', '偏移']) if (r.get(k, false)) r.error(k, '关键词和种族无需计算')
      const schema = metric === '关键词' ? keywordRefSchema : tribeRefSchema
      refs.set(ref, schema.parse({ ...base, metric }))
    } else {
      const factor = r.get('倍率', false) ? r.num('倍率', -1000000) : 1
      const offset = r.get('偏移', false) ? r.num('偏移', -1000000) : 0
      const period = r.get('统计周期', false)
        ? r.choice('统计周期', ['本场', '本局'] as const)
        : '本场'
      refs.set(
        ref,
        numberRefSchema.parse({ ...base, metric, factor, offset, ...(history ? { period } : {}) }),
      )
    }
  }
  return refs
}
function numeric(r: Row, field: string, refs: Refs, min: number): number | NumberRef {
  if (!r.get(field).startsWith('@')) return r.num(field, min)
  const ref = r.ref(field, refs)
  if (ref.metric === '关键词' || ref.metric === '种族') return r.error(field, '需要数值引用')
  return ref
}
function parseAction(r: Row, target: Target, defs: Map<string, Row>, refs: Refs): Action {
  const type = r.get('类型')
  const permanent =
    r.get('持续时间', false) &&
    r.choice('持续时间', ['本场战斗', '永久获得'] as const) === '永久获得'
  const duration = permanent ? 'PERMANENT' : 'BATTLE'
  if (permanent && (type === '召唤' || type === '造成伤害'))
    r.error('持续时间', '伤害和召唤不能永久获得')
  let op: Action
  switch (type) {
    case '修理':
    case '恢复耐久度':
      if (r.get('参数1', false) && r.num('参数1') !== 1)
        r.error('参数1', '每次固定恢复 1 点，请填 1 或留空')
      if (r.get('参数2', false)) r.error('参数2', '恢复耐久度无需第二个参数')
      if (r.get('持续时间', false) === '本场战斗')
        r.error('持续时间', '恢复耐久度在战后生效，请留空或选永久获得')
      op = { op: 'RESTORE_DURABILITY', target }
      break
    case '增加身材':
      op = {
        op: 'ADD_STATS',
        target,
        attack: numeric(r, '参数1', refs, -1000000),
        health: numeric(r, '参数2', refs, -1000000),
        duration,
      }
      break
    case '属性值翻倍':
    case '属性值翻X倍': {
      const stat = r.get('参数1', false)
        ? r.choice('参数1', ['攻击', '生命', '攻血'] as const)
        : '攻血'
      if (type === '属性值翻倍' && r.get('参数2', false) && r.num('参数2') !== 2)
        r.error('参数2', '翻倍固定为 2，自定义倍数请选择属性值翻X倍')
      op = {
        op: 'MULTIPLY_STATS',
        target,
        stat: stat === '攻击' ? 'ATTACK' : stat === '生命' ? 'HEALTH' : 'BOTH',
        factor: type === '属性值翻倍' ? 2 : numeric(r, '参数2', refs, 1),
        duration,
      }
      break
    }
    case '造成伤害':
      op = { op: 'DAMAGE', target, amount: numeric(r, '参数1', refs, 0) }
      break
    case '授予关键词': {
      const ref = r.get('参数1').startsWith('@') ? r.ref('参数1', refs) : null
      if (ref && ref.metric !== '关键词') return r.error('参数1', '需要关键词引用')
      op = {
        op: 'GRANT',
        target,
        keyword: ref ?? r.choice('参数1', keywords),
        ...(permanent ? { duration: 'PERMANENT' } : {}),
      }
      break
    }
    case '召唤':
      r.ref('参数1', defs)
      if (target !== 'SELF') r.error('类型', '召唤的目标应为自身')
      op = { op: 'SUMMON', cardId: r.get('参数1') }
      break
    default:
      return r.error('类型', '未知动作 ' + type)
  }
  return actionSchema.parse(op)
}
function namedKey<T extends Record<string, string>>(r: Row, field: string, names: T): keyof T {
  const name = r.choice(field, Object.values(names))
  return Object.keys(names).find((k) => names[k] === name)!
}
function parseCondition(r: Row, refs: Refs): Condition {
  const target = namedKey(r, '检查对象', conditionTargets)
  const op = namedKey(r, '判断', conditionOps)
  const raw = r.get('参数')
  const ref = raw.startsWith('@') ? r.ref('参数', refs) : null
  if (op === 'HAS_TRIBE') {
    if (ref && ref.metric !== '种族') return r.error('参数', '需要种族引用')
    return { target, op, value: ref ?? tribe(raw) }
  }
  if (op === 'HAS_KEYWORD') {
    if (ref && ref.metric !== '关键词') return r.error('参数', '需要关键词引用')
    return { target, op, value: ref ?? r.choice('参数', conditionKeywords) }
  }
  if (ref) return { target, op, value: numeric(r, '参数', refs, -1000000) }
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw) || !Number.isFinite(Number(raw)))
    r.error('参数', '请填写数字')
  return { target, op, value: Number(raw) }
}
function parseDoubleAura(r: Row): 'BATTLECRY' | 'SELF_DEATH' {
  if (r.get('持续时间', false) === '永久获得') r.error('持续时间', '光环不能永久获得')
  if (r.get('参数2', false)) r.error('参数2', '双倍触发无需第二个参数')
  const kind = r.choice('参数1', ['战吼', '亡语'] as const)
  return kind === '战吼' ? 'BATTLECRY' : 'SELF_DEATH'
}
function compileEffects(book: Book, defs: Map<string, Row>) {
  const refs = parseReferences(book)
  const groups = new Map<string, Map<number, Row>>()
  for (const r of rows(book, '动作')) {
    const group = r.get('动作组'),
      n = r.num('顺序', 1)
    const list = groups.get(group) ?? new Map<number, Row>()
    if (list.has(n)) r.error('顺序', '组内顺序重复')
    if (r.get('类型') === '双倍触发') parseDoubleAura(r)
    else parseAction(r, 'SELF', defs, refs)
    list.set(n, r)
    groups.set(group, list)
  }
  const conditions = new Map<string, Condition>()
  for (const [id, r] of keyed(book, '条件')) conditions.set(id, parseCondition(r, refs))
  const targets = new Map<string, Target>()
  for (const [id, r] of keyed(book, '目标')) {
    targets.set(id, namedKey(r, '选择范围', targetNames))
  }
  const effects = new Map<string, Effect>()
  for (const [id, r] of keyed(book, '效果')) {
    const target = r.ref('目标ID', targets)
    const groupRows = [...r.ref('动作组', groups)].sort(([a], [b]) => a - b).map(([, a]) => a)
    const condition = r.get('条件ID', false) ? r.ref('条件ID', conditions) : null
    const time = r.choice('触发时机', [
      '光环',
      '自身登场',
      '登场时',
      '亡语',
      ...Object.values(triggerNames),
      ...Object.values(boardTriggerNames),
    ] as const)
    if (time === '光环') {
      if (condition || groupRows.length !== 1)
        r.error('动作组', '光环仅支持单条无条件相邻关键词光环或全部友方双倍触发')
      const only = groupRows[0]
      if (only.get('类型') === '双倍触发') {
        if (target !== 'ALL_ALLIES') r.error('目标ID', '双倍触发光环的目标应为全部友方')
        effects.set(id, {
          kind: 'aura',
          zone: 'BOARD',
          target: 'ALL_ALLIES',
          grant: { double: parseDoubleAura(only) },
        })
      } else {
        const action = parseAction(only, target, defs, refs)
        if (
          target !== 'ADJACENT_ALLIES' ||
          action.op !== 'GRANT' ||
          action.duration === 'PERMANENT' ||
          typeof action.keyword !== 'string' ||
          !auraKeywords.includes(action.keyword as AuraKeyword)
        )
          return r.error('动作组', '光环仅支持无条件授予相邻友方剧毒、渗透或坚韧，不能永久获得')
        const keyword = action.keyword as AuraKeyword
        effects.set(id, {
          kind: 'aura',
          zone: 'BOARD',
          target: 'ADJACENT_ALLIES',
          grant: { keyword: keyword === '剧毒' ? 'POISONOUS' : keyword },
        })
      }
    } else {
      const actions = groupRows.map((a) => {
        if (a.get('类型') === '双倍触发') a.error('类型', '双倍触发仅可用于光环效果')
        return parseAction(a, target, defs, refs)
      })
      effects.set(id, {
        kind: 'trigger',
        on:
          time === '亡语'
            ? 'SELF_DEATH'
            : time === '自身登场' || time === '登场时'
              ? 'BATTLECRY'
              : (skills.find((s) => triggerNames[s] === time) ??
                boardTriggers.find((b) => boardTriggerNames[b] === time)!),
        ...(condition ? { when: condition } : {}),
        actions,
      })
    }
  }
  return effects
}
function appendLineup(book: Book, sheet: '初始傀儡' | '最终Boss', defs: Map<string, Row>) {
  const ordered = Array.from(keyed(book, sheet).values()).sort(
    (a, b) => a.num('顺序', 1) - b.num('顺序', 1),
  )
  if (sheet === '初始傀儡' ? ordered.length !== 9 : !ordered.length || ordered.length > 500)
    throw Error(sheet + '表需要' + (sheet === '初始傀儡' ? '恰好 9 个部件' : ' 1 至 500 层'))
  ordered.forEach((r, i) => {
    if (r.num('顺序', 1) !== i + 1) r.error('顺序', '应从 1 连续编号')
    const id = r.get('卡牌ID')
    if (defs.has(id) || /[,，、]/.test(id)) r.error('卡牌ID', '重复或含分隔符 ' + id)
    defs.set(id, r)
  })
}
export function compileBook(book: Book, exists?: (path: string) => boolean) {
  const settings = keyed(book, '填写说明')
  const version = settings.get('模板版本')?.get('填写方法')
  if (version !== '1' && version !== '2' && version !== '3')
    throw Error('填写说明表「模板版本」应为 1、2 或 3')
  if (version === '3' && !book.动态引用?.length) throw Error('模板版本 3 缺少动态引用表')
  const defs = keyed(book, '随从')
  if (!defs.size) throw Error('随从表为空')
  const filler = settings.get('补位卡牌ID')
  const fillerId = filler?.get('填写方法', false)
  if (fillerId) filler!.ref('填写方法', defs, fillerId)
  if (version !== '1') {
    if (book.动作[0]?.filter((k) => k === '持续时间').length !== 1)
      throw Error('动作表第 1 行缺失或重复字段「持续时间」')
    appendLineup(book, '初始傀儡', defs)
    appendLineup(book, '最终Boss', defs)
  }
  const weights = new Map<string, number>()
  for (const r of keyed(book, '稀有度').values())
    weights.set(r.choice('稀有度', rarities), r.num('默认权重'))
  const effects = compileEffects(book, defs)
  const cards: Card[] = []
  for (const [cardId, r] of defs) {
    const rarity = r.choice('卡图稀有度', rarities)
    const weightRarity = r.choice('权重稀有度', rarities)
    const base = r.ref('权重稀有度', weights)
    let rounds: unknown
    try {
      rounds = JSON.parse(r.get('出现轮次', false) || '[]')
    } catch {
      r.error('出现轮次', '请填写数组，如 [1,2,4]')
    }
    if (
      !Array.isArray(rounds) ||
      rounds.some((n) => !Number.isSafeInteger(n) || n < 1) ||
      new Set(rounds).size !== rounds.length
    )
      r.error('出现轮次', '请填写互不重复的正整数数组')
    const rawArt = r.get('原画', false)
    const art = rawArt ? rawArt.replace(/^(?:\.\/)?(?:public\/)?assets\//i, '') : undefined
    const ks: Keyword[] = []
    const triggers: Effect[] = []
    const summons = r.list('亡语召唤')
    if (summons.length)
      triggers.push({
        kind: 'trigger',
        on: 'SELF_DEATH',
        actions: summons.map((id) => {
          r.ref('亡语召唤', defs, id)
          return { op: 'SUMMON', cardId: id }
        }),
      })
    triggers.push(...r.list('效果组').map((id) => r.ref('效果组', effects, id)))
    for (const k of r.list('关键词')) {
      const skill = skills.find((s) => triggerNames[s] === k)
      if (k === '修理') {
        if (!hasRepair({ effects: triggers })) r.error('效果组', '修理需要引用包含修理动作的效果ID')
      } else if (skill) {
        if (!triggers.some((e) => e.kind === 'trigger' && e.on === skill))
          r.error('效果组', k + '需要引用对应触发时机的效果ID')
      } else if (keywords.includes(k as Keyword)) ks.push(k as Keyword)
      else r.error('关键词', '不支持 ' + k)
    }
    const parsed = cardSchema.safeParse({
      cardId,
      name: r.get('名称'),
      attack: r.num('攻击'),
      health: r.num('生命', 1),
      tribe: tribe(r.get('种族', false)),
      keywords: [...new Set(ks)],
      rarity,
      weightRarity,
      art,
      rounds,
      inPool: r.sheet === '随从' && r.choice('入池', ['是', '否']) === '是',
      ...(r.sheet === '随从' ? {} : { lineup: r.sheet === '初始傀儡' ? 'STARTER' : 'BOSS' }),
      ...(cardId === fillerId ? { poolFiller: true } : {}),
      weight: r.get('权重', false) ? r.num('权重') : base,
      cost: r.get('费用', false) ? r.num('费用') : undefined,
      description: r.get('描述', false),
      sourceCardId: r.get('原卡ID', false),
      effects: triggers,
    })
    if (!parsed.success) {
      const issue = parsed.error.issues[0]
      return r.error(
        (
          {
            art: '原画',
            effects: '效果组',
            name: '名称',
            cardId: '卡牌ID',
            rounds: '出现轮次',
          } as Record<string, string>
        )[String(issue.path[0])] ?? String(issue.path[0]),
        issue.message,
      )
    }
    if (art && exists && !exists(art)) r.error('原画', '找不到 ' + art)
    cards.push(parsed.data)
  }
  return { schemaVersion: 1 as const, cards }
}
