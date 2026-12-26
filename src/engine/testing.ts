// Test-only controls run production generators without exposing shortcuts to live battles.
import { Arena } from './arena'
import { type Input, type Flow, type Card, type Keyword, type Event, type Side, view } from './model'
export function fixture(data: Input) {
  const a = new Arena(structuredClone(data))
  const log: Event[] = []
  function drain(flow: Flow) {
    for (const e of flow) {
      if (log.length > 10000) throw Error('测试事件溢出')
      log.push(e)
    }
  }
  drain(a.opening())
  return {
    log,
    board: () => a.rows.player.map(view),
    names: () => a.rows.player.map((m) => m.name),
    kill(i: number) {
      a.rows.player[i].lethal = true
      drain(a.settle('enemy'))
    },
    hit(i: number, n: number, keywords: Keyword[] = []) {
      const enemy = a.rows.enemy[0]
      drain(a.damage({ ...enemy, own: keywords, keywords }, a.rows.player[i], n))
      drain(a.settle('enemy'))
    },
    turn() {
      drain(a.turn())
    },
    add(card: Card, side: Side = 'player') {
      drain(a.spawn(card, side, null, '效果召唤'))
      drain(a.settle(side))
    },
  }
}
