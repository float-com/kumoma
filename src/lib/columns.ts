import { columnsOf } from './articles.ts'

export const themes = { tea: '焙茶', sage: '青瓷', walnut: '胡桃', amber: '琥珀', indigo: '靛青' }
export type Theme = keyof typeof themes
export type Column = {
  name: string
  summary: string
  cover: string
  theme: Theme
  pinned: boolean
  order: number
}
export type Shelf = { items: Column[] }
export type Volume = Column & { count: number; published: number; latest: string; headline: string }
type Source = {
  title?: string
  category?: string
  columns?: string[]
  date?: string
  updated?: string
  status?: string
}

export function defaultColumn(name: string): Column {
  let seed = 0
  for (const ch of name) seed = (Math.imul(seed, 31) + ch.codePointAt(0)!) >>> 0
  const palette = Object.keys(themes) as Theme[]
  return {
    name,
    summary: '',
    cover: '',
    theme: palette[seed % palette.length],
    pinned: false,
    order: 1_000_000,
  }
}

// 公开书架永远由当前可见文章驱动。管理端另列出预备专栏，不把私稿或预备名称带到公开列表。
export function volumes(posts: Source[], settings: Column[] = [], manage = false) {
  const config = new Map(settings.map((item) => [item.name, item]))
  const shelf = new Map<string, Volume>()
  function get(name: string) {
    let item = shelf.get(name)
    if (!item) {
      item = {
        ...(config.get(name) ?? defaultColumn(name)),
        count: 0,
        published: 0,
        latest: '',
        headline: '',
      }
      shelf.set(name, item)
    }
    return item
  }
  for (const post of posts) {
    for (const name of new Set(columnsOf(post))) {
      const item = get(name)
      item.count++
      if (manage && post.status && post.status !== 'published') continue
      item.published++
      const date = post.updated || post.date || ''
      if (date > item.latest && date !== '—') {
        item.latest = date
        item.headline = post.title || ''
      }
    }
  }
  if (manage) for (const { name } of settings) get(name)
  return [...shelf.values()].sort(
    (a, b) =>
      Number(b.pinned) - Number(a.pinned) ||
      a.order - b.order ||
      b.published - a.published ||
      b.latest.localeCompare(a.latest) ||
      a.name.localeCompare(b.name, 'zh-CN'),
  )
}

export function description(book: Volume) {
  if (book.summary || book.headline) return book.summary || book.headline
  return book.latest ? '翻阅「' + book.name + '」的创作手记' : '静候下一篇手记'
}
