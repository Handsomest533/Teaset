import { existsSync, writeFileSync, renameSync } from 'node:fs'
import read from 'read-excel-file/node'
import { compileBook, readSheets } from '../src/content/workbook'
import { validatePool } from '../src/run/pool'
const path = process.argv[2] ?? 'data/游戏配置.xlsx'
try {
  const book = await readSheets((sheet) => read(path, { sheet }))
  const data = compileBook(book, (p) => existsSync('public/assets/' + p))
  validatePool(data.cards)
  const file = 'src/content/cards.json'
  writeFileSync(file + '.tmp', JSON.stringify(data, null, 2) + '\n')
  renameSync(file + '.tmp', file)
  console.log('校验通过，导出 ' + data.cards.length + ' 张随从至 ' + file)
} catch (e) {
  console.error(e instanceof Error ? e.message : e)
  process.exitCode = 1
}
