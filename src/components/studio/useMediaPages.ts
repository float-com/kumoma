import { useCallback, useEffect, useRef, useState } from 'react'
import { api, errorText, type Media } from '../../lib/api'

const pageSize = 24
type Page = { items: Media[]; total: number; firstTotal: number; more: boolean }

export function useMediaPages(token: string, enabled = true) {
  const [search, setSearch] = useState('')
  const query = search.trim()
  const [page, setPage] = useState<Page>()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const pending = useRef<AbortController | null>(null)
  const append = useRef(false)

  const load = useCallback(async (previous?: Page) => {
    if (!enabled || (previous && pending.current)) return
    pending.current?.abort()
    const controller = new AbortController()
    pending.current = controller
    const { signal } = controller
    setLoading(true)
    setError('')
    append.current = !!previous
    const params = new URLSearchParams({ limit: String(pageSize) })
    const before = previous?.items.at(-1)?.id
    if (before != null) params.set('before_id', String(before))
    else params.set('offset', '0')
    if (query) params.set('q', query)
    try {
      let count = NaN
      const rows = await api<Media[]>('/api/studio/media?' + params, {
        token,
        signal,
        responseHeaders: (headers) => {
          count = Number(headers.get('X-Total-Count') ?? NaN)
        },
      })
      if (signal.aborted) return
      // 以这一页的末项为边界。其他标签在列表前端新增或删除文件不会挪动下一页。
      const items = new Map(previous?.items.map((item) => [item.id, item]))
      for (const row of rows) items.set(row.id, row)
      const known = Number.isSafeInteger(count) && count >= 0
      const total = known ? count : items.size
      // 其他标签可能删除了已加载的行。整页返回时，不能用缩小的实时总数提前截断游标。
      const firstTotal = previous?.firstTotal ?? total
      const more = rows.length === pageSize && (!known || items.size < Math.max(firstTotal, total))
      setPage({ items: [...items.values()], total, firstTotal, more })
    } catch (reason) {
      if (!signal.aborted) setError(errorText(reason))
    } finally {
      if (!signal.aborted) {
        pending.current = null
        setLoading(false)
      }
    }
  }, [query, token, enabled])

  useEffect(() => {
    setPage(undefined)
    setError('')
    setLoading(true)
    const timer = query ? setTimeout(() => void load(), 250) : undefined
    if (!query) void load()
    return () => {
      clearTimeout(timer)
      pending.current?.abort()
      pending.current = null
    }
  }, [load, query])

  function remove(photo: Media) {
    setPage((current) => {
      if (!current) return current
      const items = current.items.filter((item) => item.id !== photo.id || item.url !== photo.url)
      if (items.length === current.items.length) return current
      return {
        ...current,
        items,
        firstTotal: Math.max(0, current.firstTotal - 1),
        total: Math.max(0, current.total - 1),
      }
    })
  }

  return {
    search,
    setSearch,
    data: page?.items,
    total: page?.total,
    more: page?.more,
    loading,
    error,
    reload: () => load(),
    next: () => load(page),
    retry: () => load(append.current ? page : undefined),
    remove,
  }
}
