import { readFileSync, copyFileSync, existsSync } from 'node:fs'
import { extname, resolve } from 'node:path'
import type { Plugin } from 'vite'
import type { Card } from '../src/engine/model'

function image(path: string) {
  const ext = extname(path).slice(1).toLowerCase()
  if (!/^(png|jpe?g|webp)$/.test(ext) || path.includes('..')) throw Error('无效素材路径 ' + path)
  const data = readFileSync('public/assets/' + path).toString('base64')
  return 'data:image/' + (ext === 'jpg' ? 'jpeg' : ext) + ';base64,' + data
}

// Build the dynamic image lookup from the same catalog that is bundled with the game.
// Only ship images used by the player, never unrelated files from the project.
function illustrations() {
  const { cards }: { cards: Card[] } = JSON.parse(readFileSync('src/content/cards.json', 'utf8'))
  const paths = new Set([
    'room_minimal.png',
    'oval_minion_frame.png',
    'blank_hs_card_frame.png',
    ...(existsSync('public/assets/1.jpg') ? ['1.jpg'] : []),
    ...cards.flatMap((c) => (c.art ? [c.art] : [])),
  ])
  return Object.fromEntries([...paths].map((path) => [path, image(path)]))
}

export function standalone(): Plugin {
  return {
    name: 'teaset-standalone',
    apply: 'build',
    enforce: 'post',
    config() {
      return {
        define: { __GAME_ART__: JSON.stringify(illustrations()) },
        build: { copyPublicDir: false, modulePreload: false },
      }
    },
    generateBundle: {
      order: 'post',
      handler(_, bundle) {
        const entry = bundle['index.html']
        if (entry?.type !== 'asset') throw Error('找不到游戏入口')
        let html = String(entry.source)
        const chunks = Object.values(bundle).filter((f) => f.type === 'chunk')
        const script = chunks[0]
        if (
          chunks.length !== 1 ||
          !script.isEntry ||
          script.imports.length ||
          script.dynamicImports.length
        )
          throw Error('单文件游戏不能依赖外置脚本')
        const styles = Object.values(bundle).filter(
          (f) => f.type === 'asset' && f.fileName.endsWith('.css'),
        )
        if (styles.length !== 1 || styles[0].type !== 'asset') throw Error('游戏样式未合并')
        const css = String(styles[0].source).replace(
          /url\(["']?(?:\.\.\/|\.\/|\/)assets\/([^"')]+)["']?\)/g,
          (_, path: string) => 'url(' + image(path) + ')',
        )
        if (/url\((?!data:)/.test(css)) throw Error('样式包含未打包的资源')
        // Use inline modules, with no module imports, so file:// never makes a CORS request.
        // Replacement callbacks preserve literal $ sequences in the generated code and card text.
        html = html
          .replace(
            /<script [^>]*src="[^"]+\.js"[^>]*><\/script>/,
            () =>
              '<script type="module">' + script.code.replace(/<\/script/gi, '<\\/script') + '</script>',
          )
          .replace(/<link rel="stylesheet"[^>]*>/, () => '<style>' + css + '</style>')
          .replace(/href="\.\/assets\/([^"]+)"/g, (_, path: string) =>
            existsSync('public/assets/' + path)
              ? 'href="' + image(path) + '"'
              : 'href="' + image('oval_minion_frame.png') + '"',
          )
        if (
          !html.includes('<script type="module">') ||
          !html.includes('<style>') ||
          /cdn\.jsdelivr\.net|raw\.githubusercontent\.com/.test(html)
        )
          throw Error('离线入口仍存在外部依赖')
        entry.source = html
        delete bundle[script.fileName]
        delete bundle[styles[0].fileName]
      },
    },
    writeBundle({ dir }) {
      if (dir) copyFileSync(resolve(dir, 'index.html'), '整理好的傀儡.html')
    },
  }
}
