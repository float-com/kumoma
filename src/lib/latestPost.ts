import type { PostSummary } from './api'
import { mergePosts, publicationDate, validSlug, type Listing } from './articles.ts'
import { siteInstant } from './siteDate.ts'

export type LatestPost = { title: string; href: string }
export type JournalUpdate = LatestPost | { state: 'loading' | 'offline' | 'empty' }

// 本地列表由 posts() 排除草稿。线上只接受明确发布的记录，链接由合并逻辑根据 slug 生成。
export function publicJournal(posts: Listing[], online?: PostSummary[]) {
  const published = Array.isArray(online)
    ? online.filter(
        (p) =>
          p?.status === 'published' &&
          typeof p.slug === 'string' &&
          validSlug(p.slug) &&
          typeof p.title === 'string' &&
          p.title.trim() &&
          Number.isFinite(siteInstant(publicationDate(p)).getTime()),
      )
    : []
  return mergePosts(posts, published)
}

const signal = 'kumoma:latest-post'
// 两座 Astro 岛的水合顺序不固定。只保留当前首页已发布的标题和链接，离开时释放。
let current: JournalUpdate | undefined

export function shareLatestPost(post: JournalUpdate) {
  current = post
  document.dispatchEvent(new CustomEvent(signal, { detail: post }))
  return () => {
    if (current === post) current = undefined
  }
}

export function watchLatestPost(update: (post: JournalUpdate) => void) {
  const read = () => {
    if (current) update(current)
  }
  document.addEventListener(signal, read)
  read()
  return () => document.removeEventListener(signal, read)
}
