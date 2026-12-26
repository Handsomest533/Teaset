import { defineConfig } from 'vite'
import { standalone } from './tools/standalone'
import { cardPack } from './tools/cardPack'
export default defineConfig({
  base: './',
  esbuild: { jsx: 'automatic' },
  plugins: [
    cardPack(),
    standalone(),
    {
      name: 'teaset-entry',
      configureServer(server) {
        server.httpServer?.once('listening', () =>
          setTimeout(() => {
            const url = server.resolvedUrls?.local[0]
            if (url) console.info('正式游戏 ' + url + '\n战斗试验台 ' + url + 'editor.html')
          }, 50),
        )
      },
    },
  ],
})
