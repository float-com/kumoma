export type TagCount = { tag: string; count: number }

export function tagCounts(posts: { tags: string[] }[], selected: string[]) {
  const counts = new Map<string, number>()
  for (const post of posts) {
    for (const tag of new Set(post.tags)) counts.set(tag, (counts.get(tag) ?? 0) + 1)
  }
  const pinned = selected.map((tag) => ({ tag, count: counts.get(tag) ?? 0 }))
  for (const tag of selected) counts.delete(tag)
  return pinned.concat(
    [...counts]
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, 'zh-CN')),
  )
}

export function toggleTag(selected: string[], tag: string) {
  return selected.includes(tag) ? selected.filter((name) => name !== tag) : [...selected, tag]
}

export function readFilters(search: string) {
  const params = new URLSearchParams(search)
  const tags = params.get('tags')
  const list =
    tags === null
      ? [params.get('tag') || '']
      : (tags.match(/(?:\\.|[^,])+/gu) ?? []).map((tag) => tag.replace(/\\([\\,])/g, '$1'))
  return { category: params.get('category') || '', tags: [...new Set(list.filter(Boolean))] }
}

export function filterUrl(href: string, category: string, tags: string[]) {
  const url = new URL(href)
  if (category) url.searchParams.set('category', category)
  else url.searchParams.delete('category')
  url.searchParams.delete('tag')
  url.searchParams.delete('tags')
  // 分别编码标签，保留分隔逗号。标签本身含逗号或反斜线时也能原样读回。
  if (tags.length) {
    const list = tags.map((tag) => encodeURIComponent(tag.replace(/[\\,]/g, '\\$&'))).join(',')
    url.search += (url.search ? '&' : '?') + 'tags=' + list
  }
  return url
}

export function tagCapacity(width: number, sizes: number[], more: number, total: number, pinned: number) {
  if (total === sizes.length && sizes.reduce((sum, w) => sum + w + 8, -8) <= width) return total
  let used = 0
  for (let i = 0; i < sizes.length; i++) {
    used += (i ? 8 : 0) + sizes[i]
    if (used + (i + 1 < total ? more + 8 : 0) > width) return Math.max(pinned, i, 1)
  }
  return Math.max(pinned, sizes.length)
}
