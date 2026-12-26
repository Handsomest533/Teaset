import type { Card } from '../engine/model'

export const FINAL_ROUND = 10
const filler = (cards: Card[]) => cards.find((c) => c.poolFiller && c.inPool && (c.weight ?? 0) > 0)
export function eligible(cards: Card[], round: number) {
  return cards.filter(
    (c) => c.inPool && (c.weight ?? 0) > 0 && (!c.rounds?.length || c.rounds.includes(round)),
  )
}
export function validatePool(cards: Card[]) {
  if (filler(cards)) return
  for (let r = 1; r < FINAL_ROUND; r++) {
    const n = eligible(cards, r).length
    if (n < 3)
      throw Error(
        '随从表第 ' +
          r +
          ' 轮只有 ' +
          n +
          ' 张可抽取的随从。请补足 3 张，或在填写说明表指定已入池且权重大于 0 的补位卡牌ID。',
      )
  }
}
// Round-local streams keep future encounters independent of attack and target counts.
export function roundSeed(seed: number, round: number) {
  let x = (seed + Math.imul(0x9e3779b9, round)) >>> 0
  x = Math.imul(x ^ (x >>> 16), 0x21f0aaad)
  x = Math.imul(x ^ (x >>> 15), 0x735a2d97)
  return (x ^ (x >>> 15)) >>> 0
}
export function draw(cards: Card[], round: number, seed: number) {
  const pool = eligible(cards, round)
  const trio: Card[] = []
  for (let i = 0; i < 3 && pool.length; i++) {
    const total = pool.reduce((n, c) => n + c.weight!, 0)
    let ticket = (roundSeed(seed, round * 4 + i + 10) / 4294967296) * total
    const ix = pool.findIndex((c) => (ticket -= c.weight!) < 0)
    if (ix < 0) throw Error('第 ' + round + ' 轮卡池不足')
    trio.push(...pool.splice(ix, 1))
  }
  if (trio.length < 3) {
    const card = filler(cards)
    if (!card) throw Error('第 ' + round + ' 轮卡池不足')
    while (trio.length < 3) trio.push(card)
  }
  return trio
}
