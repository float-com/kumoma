import { useCallback, useEffect, useRef, useState } from 'react'
import { api, errorText, type Media } from '../../lib/api'

const pageSize = 24
type Page = { items: Media[]; total: number; offset: number }

export function useMediaPages(token: string, enabled = true) {
  const [search, setSearch] = useState('')
  const query = search.trim()
  const [page, setPage] = useState<Page>()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const pending = useRef<AbortController | null>(null)

  const load = useCallback(async (previous?: Page) => {
    if (!enabled || (previous && pending.current)) return
    pending.current?.abort()
    const controller = new AbortController()
    pending.current = controller
    const { signal } = controller
    setLoading(true)
    setError('')
    const offset = previous?.offset ?? 0
    const params = new URLSearchParams({ limit: String(pageSize), offset: String(offset) })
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
      // 分页期间可能有其他标签上传图片，按 ID 去重，游标仍按实际读到的条数推进。
      const items = new Map(previous?.items.map((item) => [item.id, item]))
      for (const row of rows) items.set(row.id, row)
      const next = offset + rows.length
      const total = Number.isSafeInteger(count) && count >= 0 ? count : next
      setPage({ items: [...items.values()], total, offset: rows.length ? next : total })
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

  return {
    search,
    setSearch,
    data: page?.items,
    total: page?.total,
    more: !!page && page.offset < page.total,
    loading,
    error,
    reload: () => load(),
    next: () => load(page),
  }
}
