import { expect, it } from 'vitest'
import type { Card } from '../src/engine/model'
import { face } from '../src/game/LiveCard'

const card: Card = {
  cardId: 'repair',
  name: '修理工',
  attack: 2,
  health: 1,
  keywords: ['圣盾'],
  effects: [
    {
      kind: 'trigger',
      on: 'BATTLECRY',
      actions: [
        { op: 'RESTORE_DURABILITY', target: 'NEXT_IN_ORDER' },
        { op: 'RESTORE_DURABILITY', target: 'SELF' },
      ],
    },
  ],
}

it('同一卡牌的多个修理动作只显示一个修理关键词', () => {
  expect(face(card).keywords).toEqual(['圣盾', '战吼', '修理'])
  expect(face({ ...card, effects: [] }).keywords).toEqual(['圣盾'])
})

it('卡面描述已写明战吼和修理时不重复显示', () => {
  const description = '战吼：修理下一个随从和自身。'
  expect(face({ ...card, description })).toMatchObject({ keywords: ['圣盾'], desc: description })
})
