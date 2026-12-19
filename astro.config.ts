import { defineConfig } from 'astro/config'
import react from '@astrojs/react'
import sitemap from '@astrojs/sitemap'
import tailwindcss from '@tailwindcss/vite'
import { site } from './src/config/site'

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
