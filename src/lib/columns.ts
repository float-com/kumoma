import { columnsOf } from './articles.ts'
import { columnCovers, type ColumnCoverPreset } from '../config/columnCovers.ts'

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

function nameSeed(name: string) {
  let seed = 0
  for (const ch of name) seed = (Math.imul(seed, 31) + ch.codePointAt(0)!) >>> 0
  return seed
}

// 英文按单词边界匹配，避免 JavaScript 误中 Java、Daily 误中 AI。
// 同时命中时优先更具体的词组，例如「网络安全」优先于「网络」。
export function matchColumnCover(name: string) {
  const text = name.normalize('NFKC').trim().toLowerCase()
  let match: ColumnCoverPreset | undefined
  let length = 0
  for (const cover of columnCovers) {
    for (const keyword of cover.keywords) {
      if (keyword.length <= length) continue
      const word = keyword.toLowerCase()
      for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + 1)) {
        if (/^[a-z]/.test(word) && /[a-z]/.test(text[at - 1] ?? '')) continue
        if (/[a-z]$/.test(word) && /[a-z]/.test(text[at + word.length] ?? '')) continue
        match = cover
        length = word.length
        break
      }
    }
  }
  return match
}

export function recommendColumnCover(name: string, usedCovers: Iterable<string> = []) {
  return matchColumnCover(name) ?? fallbackColumnCover(name, usedCovers)
}

export function fallbackColumnCover(name: string, usedCovers: Iterable<string>) {
  const used = new Set(Array.from(usedCovers, (src) => src.split(/[?#]/, 1)[0]))
  const free = columnCovers.filter(({ src, id }) => !used.has(src) && !used.has(id))
  // 一轮用完后允许复用。批量配图中遇到重复主题，仍优先回到该主题。
  if (!free.length) {
    const match = matchColumnCover(name)
    if (match) return match
  }
  const pool = free.length ? free : columnCovers
  return pool[nameSeed(name.trim().normalize('NFKC').toLowerCase()) % pool.length]
}

export function defaultColumn(name: string): Column {
  const seed = nameSeed(name)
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
