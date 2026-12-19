import { defineCollection, z } from 'astro:content'
import { glob } from 'astro/loaders'

const blog = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/blog' }),
  schema: z.object({
    title: z.string(),
    pubDate: z.coerce.date(),
    updatedDate: z.coerce.date().optional(),
    category: z.string(),
    tags: z.array(z.string()),
    summary: z.string(),
    cover: z.string().optional(),
    series: z.string().trim().min(1).optional(),
    seriesOrder: z.number().int().positive().optional(),
    relatedProjects: z.array(z.string().trim().min(1)).optional(),
    migratedFrom: z.string().optional(),
    originalUrl: z.string().url().optional(),
    draft: z.boolean().default(false),
    example: z.boolean().default(false),
  }),
})

export const collections = { blog }
