import { existsSync } from 'node:fs'
import { defineCollection, z } from 'astro:content'
import { glob } from 'astro/loaders'
import { checkBlogTree } from './lib/staticBlog'
import { staticSlug } from './lib/articles'

const base = './src/content/blog'
checkBlogTree(base)
const owners = new Map<string, string>()
const ids = new Map<string, string>()

// Astro 5 对此入口本身计算摘要，集合定义放在这里才能在修改校验时使旧缓存失效。
const blog = defineCollection({
  loader: glob({
    pattern: '*.md',
    base,
    generateId({ entry, data, base }) {
      const name = staticSlug(entry.slice(0, -3).toLowerCase(), entry)
      const id = staticSlug(data.slug ?? name, entry)
      const other = owners.get(id)
      if (other && other !== entry) {
        if (existsSync(new URL(encodeURI(other), base)))
          throw Error(`${entry} 与 ${other} 的静态文章 Slug 重复：${id}`)
        // 文件改名时 glob 的 unlink 不会调用 generateId。
        ids.delete(other)
      }
      const previous = ids.get(entry)
      if (previous && previous !== id) owners.delete(previous)
      ids.set(entry, id)
      owners.set(id, entry)
      return id
    },
  }),
  schema: z.object({
    title: z.string(),
    pubDate: z.coerce.date(),
    updatedDate: z.coerce.date().optional(),
    category: z.string(),
    columns: z.array(z.string().trim().min(1).max(32)).max(8).optional(),
    tags: z.array(z.string()),
    summary: z.string(),
    cover: z.string().optional(),
    series: z.string().trim().min(1).optional(),
    seriesOrder: z.number().int().positive().optional(),
    relatedProjects: z.array(z.string().trim().min(1)).optional(),
    migratedFrom: z.string().optional(),
    originalUrl: z.string().url().optional(),
    draft: z.boolean().default(false),
    status: z.enum(['draft', 'private', 'published']).optional(),
    example: z.boolean().default(false),
  }),
})

export const collections = { blog }
