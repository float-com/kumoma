import { readUrl, validSlug } from './articles.ts'
import { isDemo } from '../config/mode.ts'

export type Bookmark = {
  slug: string
  title: string
  href: string
  headingId?: string
  headingText?: string
  savedAt: number
}

const key = 'kumoma-bookmark'
const change = 'kumoma:bookmark'
const fields = ['slug', 'title', 'href', 'headingId', 'headingText', 'savedAt']
// undefined 表示可读磁盘，null 表示移除时写入受限，不能再读回旧值。
let temporary: Bookmark | null | undefined

function label(value: unknown): value is string {
  return typeof value === 'string' && !!value.trim() && !/[\u0000-\u001f\u007f]/u.test(value)
}

// 只接受由公开路由与同一 slug 构成的完整地址，不对任意本机字符串做 URL 跳转。
function valid(value: unknown): value is Bookmark {
  if (!value || typeof value !== 'object' || Object.keys(value).some((k) => !fields.includes(k))) return false
  const { slug, title, href, headingId, headingText, savedAt } = value as Partial<Bookmark>
  if (typeof slug !== 'string' || !validSlug(slug) || !label(title) || typeof href !== 'string') return false
  if (typeof savedAt !== 'number' || !Number.isSafeInteger(savedAt) || savedAt <= 0) return false
  const [base, fragment, extra] = href.split('#')
  if (extra !== undefined) return false
  const online = base === readUrl(slug) || base === '/blog/read/?slug=' + slug
  // 同源切换到个人站后，旧演示书签的详情页已不存在。保留原存储，切回时仍可读。
  const local = isDemo && slug !== 'read' &&
    (base === '/blog/' + slug + '/' || base === '/blog/' + encodeURIComponent(slug) + '/')
  if (!online && !local) return false
  if (headingId === undefined) return fragment === undefined && headingText === undefined
  return (
    typeof headingId === 'string' &&
    /^[\p{L}\p{N}\p{M}_-]+$/u.test(headingId) &&
    (fragment === headingId || fragment === encodeURIComponent(headingId)) &&
    (headingText === undefined || label(headingText))
  )
}

export function readBookmark(): Bookmark | null {
  if (temporary !== undefined) return temporary
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) || 'null')
    return valid(saved) ? saved : null
  } catch {
    return null
  }
}

function update(next: Bookmark | null) {
  try {
    if (next) localStorage.setItem(key, JSON.stringify(next))
    else localStorage.removeItem(key)
    temporary = undefined
  } catch {
    temporary = next
  }
  if (typeof document !== 'undefined') {
    document.dispatchEvent(new CustomEvent(change, { detail: next, bubbles: true }))
  }
  return temporary === undefined
}

export function saveBookmark(value: Bookmark) {
  return valid(value) && update(value)
}

export function removeBookmark() {
  return update(null)
}

export function watchBookmark(callback: (bookmark: Bookmark | null) => void) {
  const sync = () => callback(readBookmark())
  const storage = (event: StorageEvent) => {
    if (event.key !== key && event.key !== null) return
    try {
      if (event.storageArea && event.storageArea !== localStorage) return
    } catch {
      return
    }
    // 重新读取最新值，避免较早排队的 storage 事件覆盖当前标签刚保存的进度。
    temporary = undefined
    sync()
  }
  sync()
  const doc = globalThis.document
  const view = globalThis.window
  doc?.addEventListener?.(change, sync)
  view?.addEventListener?.('storage', storage)
  return () => {
    doc?.removeEventListener?.(change, sync)
    view?.removeEventListener?.('storage', storage)
  }
}
