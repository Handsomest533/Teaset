import { zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { fonts, layers } from '../src/game/cardFiles'
import { unpackCardFiles, readCardDirectory } from '../tools/cardPack'
import { readFileSync, readdirSync } from 'node:fs'
import { cards } from '../src/content/cards.json'
import type { Card } from '../src/engine/model'
import local from '../cardmonyos-assets/MANIFEST.json'

// Header fixtures test the packaging boundary. Browser decoding is a separate check.
function fixture() {
  const png = Buffer.alloc(33)
  png.write('89504e470d0a1a0a0000000d49484452', 'hex')
  png.writeUInt32BE(540, 16)
  png.writeUInt32BE(670, 20)
  const woff = Buffer.alloc(48)
  woff.write('wOF2')
  woff.writeUInt32BE(48, 8)
  const files: Record<string, Uint8Array> = {}
  for (const name of Object.values(layers)) files['img/' + name] = png
  for (const { file } of fonts) files['font/' + file] = woff
  return files
}
describe('本地卡面素材包', () => {
  it('实际目录中的 16 个文件逐字节内嵌且大小符合交接清单', () => {
    const packed = readCardDirectory('cardmonyos-assets')
    const entries = [...local.fonts, ...local.img]
    expect(entries).toHaveLength(16)
    for (const { file, bytes } of entries) {
      const data = readFileSync('cardmonyos-assets/' + file)
      expect(data.length).toBe(bytes)
      const encoded = packed[file.split('/').at(-1)!].split(',')[1]
      expect(Buffer.from(encoded, 'base64').equals(data)).toBe(true)
    }
  })
  it('构建与渲染共同覆盖本地清单的全部素材', () => {
    expect(Object.values(layers).map((file) => 'img/' + file).sort()).toEqual(
      local.img.map(({ file }) => file).sort(),
    )
    expect(fonts.map(({ file }) => 'font/' + file).sort()).toEqual(
      local.fonts.map(({ file }) => file).sort(),
    )
  })
  it('卡库中已绑定的原画路径与实际文件名大小写一致', () => {
    const files = new Set(
      readdirSync('public/assets', { recursive: true, encoding: 'utf8' }).map((file) =>
        file.toString().replaceAll('\\', '/'),
      ),
    )
    for (const card of cards as Card[]) {
      if (card.art) expect(files.has(card.art), card.cardId + ' → ' + card.art).toBe(true)
    }
  })
  it('仅内嵌清单内的 16 个原文件，保留原始字节', () => {
    const files = fixture()
    const result = unpackCardFiles(zipSync({ ...files, 'extra.png': new Uint8Array(10) }))
    expect(Object.keys(result)).toHaveLength(16)
    for (const [path, bytes] of Object.entries(files)) {
      const mime = path.endsWith('.png') ? 'image/png' : 'font/woff2'
      expect(result[path.split('/')[1]]).toBe(
        'data:' + mime + ';base64,' + Buffer.from(bytes).toString('base64'),
      )
    }
  })
  it('缺文件时列出所有缺少项，拒绝重复文件名', () => {
    const files = fixture()
    expect(() => unpackCardFiles(zipSync({ ...files, 'cost.png': files['img/cost.png'] }))).toThrow(
      '重名',
    )
    delete files['img/cost.png']
    delete files['font/BlizzardGlobal.woff2']
    expect(() => unpackCardFiles(zipSync(files))).toThrow(/cost.png.*BlizzardGlobal.woff2/)
  })
  it('拒绝尺寸不对的图层与伪装成字体的错误页', () => {
    const files = fixture()
    expect(() =>
      unpackCardFiles(zipSync({ ...files, 'font/BlizzardGlobal.woff2': Buffer.from('<html>') })),
    ).toThrow('WOFF2')
    files['img/cost.png'][18] = 0
    expect(() => unpackCardFiles(zipSync(files))).toThrow('540×670')
  })
})
