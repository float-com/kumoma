import { mkdirSync, writeFileSync } from 'node:fs'
import type { Plugin } from 'vite'
import { defineConfig } from 'astro/config'
import react from '@astrojs/react'
import sitemap from '@astrojs/sitemap'
import tailwindcss from '@tailwindcss/vite'
import { site } from './src/config/site'

// 在 Rollup 仍知道模块来源时记录依赖关系，避免靠压缩后的变量名猜测。
// 只保存相对文件名和包名，清单留在 .astro，不进入公开目录。
const editorAudit: Plugin = {
  name: 'kumoma-studio-bundle',
  apply: (_config, env) => env.command === 'build' && !env.isSsrBuild,
  writeBundle(_options, bundle) {
    const graph: Record<string, { imports: string[]; dynamic: string[]; editor: string[] }> = {}
    for (const item of Object.values(bundle)) {
      if (item.type !== 'chunk') continue
      const editor = new Set<string>()
      for (const [id, mod] of Object.entries(item.modules)) {
        if (!mod.renderedLength) continue
        const path = id.replaceAll('\\', '/')
        const pkg = path.match(/\/node_modules\/(@(?:codemirror|lezer)\/[^/]+)/)?.[1]
        if (pkg) editor.add(pkg)
        if (path.endsWith('/studio/MarkdownEditor.tsx')) editor.add('MarkdownEditor')
      }
      graph[item.fileName] = { imports: item.imports, dynamic: item.dynamicImports, editor: [...editor] }
    }
    mkdirSync('.astro', { recursive: true })
    writeFileSync('.astro/studio-chunks.json', JSON.stringify(graph))
  },
}

export default defineConfig({
  site: site.url,
  output: 'static',
  integrations: [
    react(),
    sitemap({ filter: (page) => !['/studio/', '/blog/read/'].includes(new URL(page).pathname) }),
  ],
  vite: {
    server: {
      proxy: {
        // 动态 RSS 根据原请求的 Host 生成指向前端的文章链接。
        '/api': { target: 'http://127.0.0.1:8000', changeOrigin: false },
        '/uploads': 'http://127.0.0.1:8000',
      },
      fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/backend/**', '**/CODEX*_PROMPT.md'] },
      watch: { ignored: ['**/backend/**'] },
    },
    plugins: [
      tailwindcss(),
      editorAudit,
      {
        // Vite 开发模式下 public 目录不会自动查找 index.html，和静态托管保持一致。
        name: 'kumoma-demo-index',
        configureServer(server) {
          server.middlewares.use((req, _res, next) => {
            req.url = req.url?.replace(/^(\/demos\/[\w-]+\/)(?=\?|$)/, '$1index.html')
            next()
          })
        },
      },
    ],
  },
  devToolbar: { enabled: false },
  markdown: {
    shikiConfig: { theme: 'css-variables' },
  },
})
