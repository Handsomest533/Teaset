import type { Card, Gain } from './model'

// Apply the same operation to the live unit and, independently, its undamaged
// permanent stats. A temporary battle bonus cannot leak into the collection.
export function stats(attack: number, health: number, gain: Exclude<Gain, { op: 'GRANT' }>) {
  if (gain.op === 'ADD_STATS')
    return { attack: Math.max(0, attack + gain.attack), health: health + gain.health }
  return {
    attack: gain.stat === 'HEALTH' ? attack : Math.min(1000000, attack * gain.factor),
    health: gain.stat === 'ATTACK' ? health : Math.min(1000000, health * gain.factor),
  }
}

export function applyGain(card: Card, gain: Gain): Card {
  if (gain.op === 'GRANT') {
    const keywords = new Set(card.keywords)
    keywords.add(gain.keyword)
    return { ...card, keywords: [...keywords] }
  }
  const { attack, health } = stats(card.attack, card.health, gain)
  return {
    ...card,
    attack: Math.min(1000000, attack),
    health: Math.max(1, Math.min(1000000, health)),
  }
}
