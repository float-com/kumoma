import { siteDate } from './siteDate.ts'
import { isPersonal } from '../config/mode'
import { words as countWords } from './articles'
import { getCollection, type CollectionEntry } from 'astro:content'

export async function posts() {
  if (isPersonal) return []
  return (
    await getCollection('blog', ({ data }) => !data.draft && (!data.status || data.status === 'published'))
  ).sort((a, b) => b.data.pubDate.getTime() - a.data.pubDate.getTime())
}

export function staticColumns({ category, columns = [] }: CollectionEntry<'blog'>['data']) {
  return [...new Set([category, ...columns].filter(Boolean))]
}

export function postInfo(post: CollectionEntry<'blog'>) {
  const words = countWords(post.body ?? '')
  return {
    slug: post.id,
    timestamp: post.data.pubDate.getTime(),
    relatedProjects: post.data.relatedProjects || [],
    seriesOrder: post.data.seriesOrder,
    title: post.data.title,
    summary: post.data.summary,
    tags: post.data.tags,
    date: siteDate(post.data.pubDate),
    category: post.data.category,
    columns: staticColumns(post.data),
    ...(post.data.updatedDate && { updated: siteDate(post.data.updatedDate) }),
    series: post.data.series,
    href: `/blog/${post.id}/`,
    words,
    minutes: Math.max(1, Math.ceil(words / 350)),
  }
}
