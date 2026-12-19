import { defineConfig } from 'astro/config'
import react from '@astrojs/react'
import sitemap from '@astrojs/sitemap'
import tailwindcss from '@tailwindcss/vite'
import { site } from './src/config/site'

export default defineConfig({
  site: site.url,
  output: 'static',
  integrations: [react(), sitemap()],
  vite: {
    plugins: [
      tailwindcss(),
      {
        // Vite 开发模式下 public 目录不会自动查找 index.html，和静态托管保持一致。
        name: 'atelier-demo-index',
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
