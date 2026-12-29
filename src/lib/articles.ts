import { siteDate, siteInstant } from './siteDate.ts'
import type { PostSummary, Preset } from './api'
import type { postInfo } from './blog'

export type Listing = ReturnType<typeof postInfo> & { preset?: Preset; updated?: string }

// 迁移脚本会保留中文文件名。编辑器、阅读器和后端的标识规则保持一致。
export function validSlug(value: string) {
  return /^[a-z0-9\p{Script=Han}][a-z0-9\p{Script=Han}_-]{0,95}$/u.test(value)
}

// 预览时输入法可能交付尚未配对的代理项，不能把它交给 encodeURIComponent。
export function readUrl(slug: string) {
  return '/blog/read/?slug=' + encodeURIComponent(slug.replace(/[\uD800-\uDFFF]/gu, '\uFFFD'))
}

export function validArticleUrl(value: string) {
  if (!value || Array.from(value).length > 2048 || /[\s\\\x00-\x1f\x7f]/u.test(value)) return false
  if (/^\/(?!\/)/.test(value)) return true
  const authority = /^https?:\/\/([^/?#]+)/i.exec(value)?.[1]
  if (!authority || authority.includes('@') || authority.endsWith(':') || !URL.canParse(value)) return false
  const url = new URL(value)
  return !!url.hostname && url.port !== '0' && !url.username && !url.password
}

// 外部 Markdown 和元数据中的协议相对地址统一用 HTTPS，仍执行完整的链接校验。
export function normalizeArticleUrl(value: string) {
  const url = value.startsWith('//') ? 'https:' + value : value
  if (/[<>"\uFFFD]/.test(url) || !validArticleUrl(url)) return null
  if (url.startsWith('/')) return url
  const host = new URL(url).hostname
  if (
    !host.startsWith('[') &&
    host
      .replace(/\.$/, '')
      .split('.')
      .some((part) => !part || part.length > 63 || /(^-|-$|[^a-z0-9_-])/.test(part))
  )
    return null
  return url
}

export function staticSlug(value: unknown, source: string, seen?: Set<string>) {
  if (typeof value !== 'string' || !validSlug(value))
    throw Error(
      source + ' 的静态文章 Slug 不合法，须为 1 至 96 个汉字、小写字母、数字、短横线或下划线，首字不能是符号',
    )
  if (value === 'read') throw Error(source + ' 与保留的在线阅读器路由 /blog/read/ 冲突')
  if (seen?.has(value)) throw Error(source + ' 的静态文章 Slug 重复：' + value)
  seen?.add(value)
  return value
}

export function filterPosts(posts: Listing[], category: string, tag: string | string[], query: string) {
  const term = query.trim().toLowerCase()
  const tags = Array.isArray(tag) ? tag : tag ? [tag] : []
  return posts.filter(
    (p) =>
      (!category || category === p.category || p.columns?.includes(category)) &&
      tags.every((selected) => p.tags.includes(selected)) &&
      (!term || [p.title, p.summary, p.category, ...(p.columns ?? []), p.series, ...p.tags]
        .join(' ')
        .toLowerCase()
        .includes(term)),
  )
}

export function columnsOf(p: { category?: string; columns?: string[] }) {
  return p.columns?.length ? p.columns : p.category ? [p.category] : []
}

export function categoryUrl(name: string) {
  return '/blog/?category=' + encodeURIComponent(name)
}

// 旧接口仅有创建时间。新稿从第一次公开开始排序，修改或撤回重发不顶帖。
export function publicationDate(post: Pick<PostSummary, 'published_at' | 'created_at'>) {
  const date = post.published_at || post.created_at
  return typeof date === 'string' ? date : ''
}

export function mergePosts(local: Listing[], online: PostSummary[] = []): Listing[] {
  const seen = new Map(local.map((post) => [post.slug, post]))
  for (const p of online) {
    if (p.status && p.status !== 'published') continue
    const published = publicationDate(p)
    seen.set(p.slug, {
      slug: p.slug,
      title: p.title,
      category: p.category,
      columns: columnsOf(p),
      summary: p.summary,
      tags: p.tags,
      date: siteDate(published),
      ...(p.updated_at && { updated: siteDate(p.updated_at) }),
      timestamp: siteInstant(published).getTime(),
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
