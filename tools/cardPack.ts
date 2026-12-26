import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { unzipSync } from 'fflate'
import { normalizePath, type Plugin } from 'vite'
import { fonts, layers } from '../src/game/cardFiles'

const names = new Set<string>([...Object.values(layers), ...fonts.map((f) => f.file)])
const basename = (path: string) => path.split(/[\\/]/).at(-1)!
const pack = 'data/CardmonyOS.zip'
const directory = 'cardmonyos-assets'

export function readCardDirectory(root: string, watch?: (file: string) => void) {
  const files: Record<string, Uint8Array> = {}
  for (const name of names) {
    const file = join(root, name.endsWith('.woff2') ? 'font' : 'img', name)
    if (!existsSync(file)) continue
    watch?.(file)
    files[name] = readFileSync(file)
  }
  return encodeCardFiles(files)
}

// Read only the requested files in memory. Archive paths are never written to disk.
export function unpackCardFiles(zip: Uint8Array) {
  const seen = new Set<string>()
  let size = 0
  const files = unzipSync(zip, {
    filter(entry) {
      const name = basename(entry.name)
      if (!names.has(name) || entry.name.startsWith('__MACOSX/')) return false
      if (seen.has(name)) throw Error('卡面素材重名：' + name)
      seen.add(name)
      size += entry.originalSize
      if (size > 128 * 1024 * 1024) throw Error('卡面素材超过 128 MB')
      return true
    },
  })
  return encodeCardFiles(files)
}

function encodeCardFiles(files: Record<string, Uint8Array>) {
  const available = new Set(Object.keys(files).map(basename))
  const missing = [...names].filter((n) => !available.has(n))
  if (missing.length) throw Error('卡面素材缺少 ' + missing.join('、'))
  const resources: Record<string, string> = {}
  for (const [path, bytes] of Object.entries(files)) {
    const name = basename(path)
    const data = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const font = name.endsWith('.woff2')
    if (font) {
      if (
        data.length < 48 ||
        data.toString('ascii', 0, 4) !== 'wOF2' ||
        data.readUInt32BE(8) !== data.length
      )
        throw Error('不是有效的 WOFF2 字体：' + name)
    } else {
      if (
        data.length < 33 ||
        data.toString('hex', 0, 8) !== '89504e470d0a1a0a' ||
        data.toString('ascii', 12, 16) !== 'IHDR' ||
        data.readUInt32BE(16) !== 540 ||
        data.readUInt32BE(20) !== 670
      )
        throw Error('卡框应为 540×670 的 PNG：' + name)
    }
    resources[name] =
      'data:' + (font ? 'font/woff2' : 'image/png') + ';base64,' + data.toString('base64')
  }
  return resources
}

export function cardPack(): Plugin {
  const id = 'virtual:teaset-card-pack'
  return {
    name: 'teaset-card-pack',
    resolveId(source) {
      if (source === id) return '\0' + id
    },
    transformIndexHtml(html) {
      const license = join(directory, 'LICENSE')
      if (!existsSync(license)) return html
      const notice = readFileSync(license, 'utf8').replaceAll('--', '- -')
      return html.replace('<head>', () => '<head>\n<!-- CardmonyOS\n' + notice + '\n-->')
    },
    load(source) {
      if (source !== '\0' + id) return
      if (existsSync(directory)) {
        const resources = readCardDirectory(directory, (file) =>
          this.addWatchFile(normalizePath(resolve(file))),
        )
        this.info(
          '已从 ' +
            directory +
            ' 载入 ' +
            fonts.length +
            ' 个字体和 ' +
            Object.keys(layers).length +
            ' 张卡框图层',
        )
        return 'export default ' + JSON.stringify(resources)
      }
      if (!existsSync(pack)) {
        this.warn('未提供 ' + directory + ' 或 ' + pack + '，单文件版沿用交接包空白卡框及本机字体')
        return 'export default null'
      }
      this.addWatchFile(normalizePath(resolve(pack)))
      const resources = unpackCardFiles(readFileSync(pack))
      this.info('已载入卡面素材包，共 ' + Object.keys(resources).length + ' 项')
      return 'export default ' + JSON.stringify(resources)
    },
  }
}
