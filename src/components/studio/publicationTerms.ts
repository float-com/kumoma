import { columnsOf } from '../../lib/articles.ts'
import { parseTags } from '../../lib/studioSnapshots.ts'

type Source = { slug: string; columns?: string[]; category?: string; tags?: string[] }
type ShelfItem = { name: string; pinned: boolean }
export type TermKind = 'columns' | 'tags'
export type Term = { name: string; count: number; pinned: boolean }
export type Selection = { values: string[]; input: string }
export const termRules = {
  columns: { label: '专栏', limit: 8 },
  tags: { label: '标签', limit: 18 },
}

export function termKey(kind: TermKind, name: string) {
  return kind === 'tags' ? name.trim().toLowerCase() : name.trim()
}

function rank(a: Term, b: Term) {
  return Number(b.pinned) - Number(a.pinned) || b.count - a.count || a.name.localeCompare(b.name, 'zh-CN')
}

// 在线编辑过的静态归档以当前版本为准。每篇文章对同一词最多贡献一次计数。
export function publicationTerms(online: Source[], archive: Source[], configured: ShelfItem[]) {
  const posts = new Map([...archive, ...online].map((post) => [post.slug, post]))
  const columns = new Map<string, Term>()
  const tags = new Map<string, Term>()
  function record(pool: Map<string, Term>, key: string, name: string, count: number, pinned = false) {
    if (!key) return
    const item = pool.get(key) ?? { name, count: 0, pinned: false }
    item.count += count
    item.pinned ||= pinned
    pool.set(key, item)
  }
  for (const item of configured) {
    const name = item.name.trim()
    if (name !== '未分类') record(columns, name, name, 0, item.pinned)
  }
  for (const post of posts.values()) {
    for (const name of new Set(columnsOf(post).map((s) => s.trim()))) {
      if (name !== '未分类') record(columns, name, name, 1)
    }
    const seen = new Set<string>()
    for (const tag of post.tags ?? []) {
      const key = termKey('tags', tag)
      if (!seen.has(key)) record(tags, key, tag.trim(), 1)
      seen.add(key)
    }
  }
  if (!posts.size) {
    if (!columns.size) for (const name of ['技术笔记', '独立游戏', '随笔']) record(columns, name, name, 0)
    for (const name of ['Python', 'Java', 'C++']) record(tags, termKey('tags', name), name, 0)
  }
  return { columns: [...columns.values()].sort(rank), tags: [...tags.values()].sort(rank) }
}

// 保留勾选顺序。匹配已有标签时采用候选池的拼写，专栏则保留书架的精确名称。
export function mergeTerms(kind: TermKind, values: string[], input: string, options: Term[]) {
  const names = new Map(options.map(({ name }) => [termKey(kind, name), name]))
  const result = new Map<string, string>()
  for (const value of [...values, ...parseTags(input)]) {
    const key = termKey(kind, value)
    if (key && !(kind === 'columns' && key === '未分类') && !result.has(key))
      result.set(key, names.get(key) ?? value.trim())
  }
  return [...result.values()]
}

export function termIssue(kind: TermKind, values: string[]) {
  const { label, limit } = termRules[kind]
  if (values.length > limit || values.some((item) => Array.from(item).length > 32))
    return `最多填写 ${limit} 个${label}，每个${label}不超过 32 字。`
  return ''
}
