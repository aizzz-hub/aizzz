import { URL } from 'node:url'
import { defineConfig } from 'astro/config'
import { appendFile, readdir } from 'node:fs/promises'

export default defineConfig({
  site: 'https://aizzz.dev',
  output: 'static',
  build: { inlineStylesheets: 'never' },
  integrations: [
    {
      name: 'asset-cache',
      hooks: {
        'astro:build:done': async ({ dir }) => {
          // 通配规则也会命中 404。仅对本次构建中带哈希的脚本和样式设置长期缓存。
          const assets = await readdir(new URL('_astro/', dir))
          const rules = assets
            .filter((file) => /\.[\w-]{8}\.(css|js)$/.test(file))
            .map(
              (file) => `\n/_astro/${file}\n  Cache-Control: public, max-age=31536000, immutable\n`,
            )
          await appendFile(new URL('_headers', dir), rules.join(''))
        },
      },
    },
  ],
})
