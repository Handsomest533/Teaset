import { Arena } from './arena'
import {
  PREVIOUS_RULES,
  RULES,
  parseInput,
  type Event,
  type Field,
  type Input,
  type Result,
  type View,
} from './model'
export * from './model'

export class Battle {
  readonly input: Input
  readonly log: Event[] = []
  board: Field<View> = { player: [], enemy: [] }
  result?: Result
  readonly #arena: Arena
  readonly #flow: Generator<Event, void, unknown>
  constructor(data: Input) {
    this.input = parseInput(data)
    this.#arena = new Arena(structuredClone(this.input))
    this.#flow = this.#arena.run()
  }
  next(): Event | undefined {
    if (this.result) return
    const e =
      this.log.length + 1 >= (this.input.limit ?? 10000)
        ? this.#arena.abort('超过事件上限')
        : this.#flow.next().value
    if (!e) throw Error('未生成结算事件')
    this.log.push(e)
    this.board = e.board
    this.result = e.result
    return e
  }
}
export const createBattle = (data: Input) => new Battle(data)
export const step = (s: Battle) => s.next()
export function simulate(input: Input) {
  const s = createBattle(input)
  while (!s.result) step(s)
  return s
}
export function exportReplay(s: Battle) {
  return JSON.stringify({ rules: RULES, input: s.input, log: s.log })
}
export function importReplay(text: string) {
  const data = JSON.parse(text)
  if (![RULES, PREVIOUS_RULES, 'teaset-1'].includes(data?.rules)) throw Error('不兼容的规则版本')
  const s = simulate(data.rules === RULES ? data.input : { ...data.input, legacyInitiative: true })
  if (
    !Array.isArray(data.log) ||
    data.log.length > s.log.length ||
    JSON.stringify(s.log.slice(0, data.log.length)) !== JSON.stringify(data.log)
  )
    throw Error('战斗日志与复算结果不一致')
  return s
}
