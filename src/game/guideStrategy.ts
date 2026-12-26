import type { Part, Run } from '../run'
import type { BuildGuide } from './recommend'

export const starter = (p: Part) => p.partId.startsWith('base-')
const owns = (r: Run, id: string) => r.parts.some((p) => p.card.cardId === id)
const venom = (p: Part) => p.card.keywords?.includes('剧毒')

// Rank missing pieces by role. Collecting a second copy is a separate decision.
const priorities: Record<string, Record<string, number>> = {
  'reborn-tide': { '021': 200, '017': 197, '019': 195, '024': 192, '023': 172, '020': 96 },
  'fish-baron': {
    '014': 200,
    '017': 175,
    '019': 166,
    '027': 159,
    '021': 157,
    '024': 150,
    '016': 104,
    '012': 99,
    '026': 96,
  },
  'steal-baron': { '008': 200, '017': 177, '019': 170, '021': 163, '024': 155, '006': 147 },
  'swarm-shield': {
    '031': 200,
    '017': 184,
    '023': 178,
    '024': 175,
    '018': 115,
    '028': 114,
    '020': 113,
    '029': 112,
  },
  'overflow-cannon': {
    '030': 200,
    '024': 190,
    '017': 182,
    '028': 150,
    '029': 145,
    '018': 137,
    '026': 124,
    '020': 106,
  },
}
const support: Record<string, number> = {
  '017': 138,
  '019': 114,
  '021': 110,
  '023': 117,
  '024': 120,
  '005': 65,
  '022': 64,
  '020': 58,
  '008': 106,
  '006': 70,
  '031': 78,
}
const copies: Record<string, number> = {
  '017': 95,
  '019': 81,
  '023': 55,
  '024': 65,
  '008': 75,
  '031': 58,
  '030': 78,
  '018': 52,
  '028': 54,
  '029': 51,
}

function priority(id: string, g: BuildGuide) {
  return (
    priorities[g.id]?.[id] ??
    support[id] ??
    (g.lineup.includes(id) ? 100 : g.helpers.includes(id) ? 60 : 0)
  )
}
export function wanted(r: Run, g: BuildGuide, id: string) {
  const n = r.parts.filter((p) => p.card.cardId === id).length
  const capture = r.parts.some((p) => p.remainingDeployments && venom(p))
  if (n) {
    if (n > 1 || !priority(id, g)) return 0
    if (id === '030' && g.id === 'overflow-cannon') return 116
    return copies[id] ?? 0
  }
  // Preserve a poison charge to recruit a late giant.
  if (!capture && ['005', '023', '024'].includes(id) && g.id === 'steal-baron')
    return Math.max(priority(id, g), id === '005' ? 158 : 172)
  if (g.id === 'reborn-tide' && id === '023' && owns(r, '024')) return 74
  if (g.id === 'swarm-shield' && id === '023') return 190
  if (g.id === 'fish-baron' && id === '027' && owns(r, '014')) return 174
  if (g.id === 'steal-baron' && id === '006' && capture && !owns(r, '008')) return 174
  return priority(id, g)
}

export function keep(r: Run, g: BuildGuide, p: Part) {
  if (starter(p)) return p.card.attack
  const id = p.card.cardId
  const duplicate = r.parts.some((q) => q !== p && q.card.cardId === id)
  const bonus = id === '014' && p.card.attack > 1 ? 100 : 0
  return (duplicate ? (copies[id] ?? 20) : priority(id, g)) + bonus + p.remainingDeployments
}

// Try the tracked build first. Alternatives keep existing copies distinct,
// including duplicates from different rounds. Avoid permuting all nine slots.
export function bossCandidates(r: Run, g: BuildGuide) {
  const parts = r.parts.slice().sort((a, b) => keep(r, g, b) - keep(r, g, a))
  const available = (id: string) => owns(r, id)
  const candidates: string[][] = []
  const add = (slots: string[], tail: boolean, subs = false) => {
    const rest = parts.slice()
    const order: string[] = []
    for (const id of slots) {
      for (const choice of [id, ...(subs ? (g.substitutes?.[id] ?? []) : [])]) {
        const i = rest.findIndex((p) => p.card.cardId === choice)
        if (i < 0) continue
        order.push(rest.splice(i, 1)[0].partId)
        break
      }
    }
    if (tail) order.push(...rest.map((p) => p.partId))
    if (order.length) candidates.push(order)
  }
  const preferred = [...g.lineup, ...(g.tightBoss ? [] : [...g.lineup, ...g.helpers])]
  add(preferred, false, true)
  // A terminal reborn branch can be cut off by filling the board too soon.
  // Compare short chains before appending spare bodies.
  const tide = () => {
    for (const last of ['024', '023']) {
      if (!available(last)) continue
      add(['021', '017', '019', last], false)
      add(['021', '017', '017', '019', last], false)
      add(['021', '017', '019', '019', last], false)
    }
  }
  if (g.id === 'reborn-tide') tide()
  if (g.id === 'steal-baron' || g.id === 'fish-baron') {
    for (const carry of g.id === 'steal-baron' ? ['008', '006'] : ['014']) {
      if (available(carry)) add(['021', '017', '019', carry], false)
    }
  }
  add(preferred, true, true)
  const layout = (...ids: number[]) =>
    add(
      ids.map((id) => String(id).padStart(3, '0')),
      true,
    )
  if (g.id === 'overflow-cannon' && available('030')) {
    layout(17, 17, 30, 24, 28, 29, 18, 26, 20)
    layout(17, 30, 24, 18, 28, 29, 26, 20, 30)
    layout(17, 30, 24, 26, 29, 28, 18, 20)
    layout(17, 30, 23, 28, 24, 18, 26, 29)
    layout(17, 30, 18, 26, 24, 18, 30, 28, 29, 20)
    layout(21, 17, 30, 24, 28, 29, 18, 26)
  }
  if (g.id === 'fish-baron' && available('014')) {
    layout(21, 17, 19, 14, 23, 24, 20)
    layout(17, 19, 14, 21, 24, 23)
    layout(27, 17, 19, 14, 24, 20)
    layout(17, 17, 19, 19, 14, 24)
  }
  if (g.id === 'steal-baron') {
    layout(21, 17, 17, 19, 19, 8, 6, 24, 20, 23, 31)
    layout(17, 19, 8, 6, 24, 20)
  }
  if (available('031')) {
    layout(17, 23, 31, 18, 28, 29, 20, 24)
    if (g.id === 'swarm-shield') {
      layout(17, 17, 23, 31, 28, 29, 18, 24, 20)
      layout(17, 23, 31, 24, 28, 18, 29, 20)
      layout(17, 23, 31, 20, 24, 28, 29, 18)
      layout(17, 23, 31, 31, 18, 24, 28, 29)
    }
    layout(21, 17, 23, 31, 24, 18, 28, 29, 20)
    layout(17, 31, 24, 18, 28, 29, 20)
  }
  if (available('008') || available('006')) layout(21, 17, 17, 19, 19, 8, 6, 24, 20)
  layout(21, 17, 17, 19, 19, 24, 23, 31, 20, 28, 29, 18, 30)
  layout(17, 17, 19, 19, 24, 23, 31, 20)

  if (g.id !== 'reborn-tide' && available('021') && available('019')) tide()
  return candidates
}
