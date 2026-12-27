import { readdirSync } from 'node:fs'
import { relative, resolve } from 'node:path'
import { staticSlug } from './articles.ts'

// 与 /blog/[slug]、后端 registry 共用单层目录约定。只扫描路径，正文仍由 Astro 加载。
export function checkBlogTree(directory: string) {
  const seen = new Set<string>()
  for (const entry of readdirSync(directory, { recursive: true, withFileTypes: true })) {
    if (entry.isDirectory() || !/\.md$/i.test(entry.name)) continue
    const path = relative(directory, resolve(entry.parentPath, entry.name))
    if (path !== entry.name || !entry.name.endsWith('.md'))
      throw Error('静态博客仅支持单层 *.md 文件，请检查 src/content/blog/' + path)
    staticSlug(entry.name.slice(0, -3).toLowerCase(), path, seen)
  }
}
