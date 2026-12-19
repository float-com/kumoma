import type { PostSummary, Preset } from './api'
import type { postInfo } from './blog'

export type Listing = ReturnType<typeof postInfo> & { preset?: Preset }

// 迁移脚本会保留中文文件名。编辑器、阅读器和后端的标识规则保持一致。
export function validSlug(value: string) {
  return /^[a-z0-9\p{Script=Han}][a-z0-9\p{Script=Han}_-]{0,95}$/u.test(value)
}

export function readUrl(slug: string) {
  return '/blog/read/?slug=' + encodeURIComponent(slug)
}

export function filterPosts(posts: Listing[], category: string, tag: string, query: string) {
  const term = query.trim().toLowerCase()
  return posts.filter(
    (p) =>
      (category === '全部' || category === p.category) &&
      (!tag || p.tags.includes(tag)) &&
      [p.title, p.summary, p.category, p.series, ...p.tags].join(' ').toLowerCase().includes(term),
  )
}

export function mergePosts(local: Listing[], online: PostSummary[] = []): Listing[] {
  const seen = new Map(local.map((post) => [post.slug, post]))
  for (const p of online) {
    seen.set(p.slug, {
      slug: p.slug,
      title: p.title,
      category: p.category,
      summary: p.summary,
      tags: p.tags,
      date: p.created_at.slice(0, 10),
      timestamp: Date.parse(p.created_at),
      series: p.series ?? undefined,
      seriesOrder: p.series_order ?? undefined,
      relatedProjects: p.related_projects,
      href: readUrl(p.slug),
      words: p.word_count,
      minutes: Math.max(1, Math.ceil(p.word_count / 350)),
      preset: p.style_preset,
    })
  }
  return [...seen.values()].sort((a, b) => b.timestamp - a.timestamp)
}

export function words(text: string) {
  return text.match(/[\p{Script=Han}]|[a-zA-Z0-9_]+/gu)?.length ?? 0
}
