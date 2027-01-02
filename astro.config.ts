import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { loadEnv, type Plugin } from 'vite'
import { defineConfig } from 'astro/config'
import react from '@astrojs/react'
import sitemap from '@astrojs/sitemap'
import tailwindcss from '@tailwindcss/vite'
import { site } from './src/config/site'
import { parseKumomaMode } from './src/config/mode'

// 只读取公开配置。站点根地址也可由打包环境提供，无需修改开源示例。
const published = loadEnv(process.env.NODE_ENV ?? 'production', process.cwd(), 'PUBLIC_KUMOMA_')
const mode = parseKumomaMode(published.PUBLIC_KUMOMA_MODE)
const siteUrl = published.PUBLIC_KUMOMA_SITE_URL ?? site.url
let origin = new URL(siteUrl).origin

// 在 Rollup 仍知道模块来源时记录依赖关系，避免靠压缩后的变量名猜测。
// 只保存相对文件名和包名，清单留在 .astro，不进入公开目录。
const editorEntries = ['ArticleEditor', 'MarkdownEditor']
const entryIds = new Map<string, string>()
const editorAudit: Plugin = {
  name: 'kumoma-studio-bundle',
  apply: (_config, env) => env.command === 'build' && !env.isSsrBuild,
  // 手动重试时才取最新文件名。保证两个懒加载入口都保留 default 导出，
  // 即使 Rollup 将其余共享模块合并进同一个分块，也不用猜测压缩后的导出名。
  buildStart() {
    for (const name of editorEntries) {
      const id = resolve('src/components/studio', name + '.tsx').replaceAll('\\', '/')
      entryIds.set(name, this.emitFile({ type: 'chunk', name, id, preserveSignature: 'strict' }))
    }
  },
  generateBundle() {
    const entries = Object.fromEntries([...entryIds].map(([name, id]) => [name, '/' + this.getFileName(id)]))
    this.emitFile({ type: 'asset', fileName: 'studio/editor-assets.json', source: JSON.stringify(entries) })
  },
  writeBundle(_options, bundle) {
    const graph: Record<string, { imports: string[]; dynamic: string[]; editor: string[]; math: boolean; manager: boolean }> = {}
    for (const item of Object.values(bundle)) {
      if (item.type !== 'chunk') continue
      const editor = new Set<string>()
      let math = false
      let manager = false
      for (const [id, mod] of Object.entries(item.modules)) {
        if (!mod.renderedLength) continue
        const path = id.replaceAll('\\', '/')
        if (path.includes('/node_modules/katex/') || path.endsWith('/src/lib/math.ts')) math = true
        if (/\/studio\/(SettingsDesk|ResumeDesk|CatalogDesk|ColumnDesk|Dashboard|Visits)\.tsx$/.test(path)) manager = true
        const pkg = path.match(/\/node_modules\/(@(?:codemirror|lezer)\/[^/]+)/)?.[1]
        if (pkg) editor.add(pkg)
        if (path.endsWith('/studio/MarkdownEditor.tsx')) editor.add('MarkdownEditor')
      }
      graph[item.fileName] = { imports: item.imports, dynamic: item.dynamicImports, editor: [...editor], math, manager }
    }
    mkdirSync('.astro', { recursive: true })
    writeFileSync('.astro/studio-chunks.json', JSON.stringify(graph))
  },
}

export default defineConfig({
  site: siteUrl,
  output: 'static',
  integrations: [
    react(),
    {
      name: 'kumoma-site-mode',
      hooks: {
        'astro:config:done'({ config }) {
          // 同时覆盖命令行 --site。禁止路径、凭据、查询串和片段。
          const url = new URL(config.site ?? siteUrl)
          if (!/^https?:$/.test(url.protocol) || url.href !== url.origin + '/')
            throw Error('PUBLIC_KUMOMA_SITE_URL 必须是 HTTP(S) 站点根地址')
          origin = url.origin
        },
        'astro:build:done'({ dir }) {
          // Astro 默认复制 public。只排除构建输出里的演示附件，保留独立彩蛋游戏。
          if (mode === 'personal') {
            const examples = [
              'files/resume.pdf', 'videos/xiaohutao.webm',
              'images/demos/autumn.webp', 'images/demos/forest.webp', 'images/demos/harvest.webp',
              ...['architecture', 'hud', 'ledger', 'music', 'pixels', 'porter']
                .map((name) => `images/placeholders/${name}.svg`),
            ]
            for (const file of examples) rmSync(new URL(file, dir), { force: true })
          }
          const target = JSON.stringify({ mode, origin })
          writeFileSync('.astro/kumoma-mode.json', target)
          writeFileSync(new URL('kumoma-mode.json', dir), target)
        },
      },
    },
    sitemap({ filter: (page) => !['/studio/', '/blog/read/', '/works/view/'].includes(new URL(page).pathname) }),
  ],
  vite: {
    define: { 'import.meta.env.PUBLIC_KUMOMA_MODE': JSON.stringify(mode) },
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
