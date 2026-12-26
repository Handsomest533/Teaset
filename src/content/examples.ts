import type { Card, Effect, Input } from '../engine/model'
export const beast: Effect = {
  kind: 'trigger',
  on: 'BATTLECRY',
  when: { target: 'PREVIOUS_IN_ORDER', op: 'HAS_TRIBE', value: 'BEAST' },
  actions: [{ op: 'ADD_STATS', target: 'SELF', attack: 3, health: 3, duration: 'BATTLE' }],
}
export const toxic: Effect = {
  kind: 'aura',
  zone: 'BOARD',
  target: 'ADJACENT_ALLIES',
  grant: { keyword: 'POISONOUS' },
}
export function boss(cards?: Card[]): Card[] {
  const layers = cards?.filter((c) => c.lineup === 'BOSS')
  if (layers?.length) return layers
  return Array.from({ length: 100 }, (_, i) => ({
    cardId: 'boss-' + (100 - i),
    name: '血骨 ' + (100 - i),
    attack: 100 - i,
    health: 100 - i,
    tribe: 'UNDEAD',
    art: '1.jpg',
  }))
}
export function keywordDemo(): Input {
  const effects: Effect[] = (['BATTLECRY', 'FRENZY', 'HONORABLE_KILL', 'OVERKILL'] as const).map(
    (on) => ({
      kind: 'trigger',
      on,
      actions: [{ op: 'ADD_STATS', attack: 1, health: 1, target: 'SELF', duration: 'BATTLE' }],
    }),
  )
  return {
    seed: 27,
    contentVersion: 'keyword-1',
    player: [
      {
        cardId: 'demo-hero',
        name: '试炼者',
        attack: 1,
        health: 8,
        effects,
        art: '10.png',
      },
    ],
    enemy: [
      { cardId: 'dummy1', name: '先锋', attack: 1, health: 5 },
      { cardId: 'dummy2', name: '木靶', attack: 0, health: 3 },
    ],
  }
}
export function demo(): Input {
  return {
    contentVersion: 'demo-1',
    seed: 27,
    targets: [0, 1, 0, 0],
    player: [
      {
        cardId: 'A',
        name: 'A',
        attack: 1,
        health: 1,
        keywords: ['复生'],
        tribe: 'BEAST',
        art: '10.png',
      },
      { cardId: 'B', name: 'B', attack: 1, health: 2 },
      { cardId: 'C', name: 'C', attack: 1, health: 4 },
    ],
    enemy: [{ cardId: 'D', name: '守卫', attack: 1, health: 20, art: '1.jpg' }],
  }
}
