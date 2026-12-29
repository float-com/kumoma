import { useEffect, useState } from 'react'
import { ArrowUpRight, Search } from 'lucide-react'
import { useRemote } from '../../lib/remote'
import type { WorksData, AssetsData } from '../../lib/showcase'
import { readUrl } from '../../lib/articles'
import type { PostSummary } from '../../lib/api'
import { unlock } from '../../lib/feedback'
import Dialog from './Dialog'
import { loadSearchIndex, navigationEntries, type SearchItem } from '../../lib/searchIndex'

export default function SearchModal() {
  const [open, show] = useState(false)
  const [index, setIndex] = useState<SearchItem[]>()
  const [failed, setFailed] = useState(false)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    if (!open || index) return
    let active = true
    setFailed(false)
    void loadSearchIndex().then(
      (entries) => {
        if (active) setIndex(entries)
      },
      () => {
        if (active) setFailed(true)
      },
    )
    return () => {
      active = false
    }
  }, [open, index, retry])
  const [query, setQuery] = useState('')
  const [selection, select] = useState({ href: '', index: 0 })
  const {
    data = [],
    loading: onlineLoading,
    error: onlineError,
    reload: reloadOnline,
  } = useRemote<PostSummary[]>(open ? '/api/posts' : '')
  const onlineFailed = !onlineLoading && !!onlineError
  const loading = onlineLoading || (!index && !failed)
  const unavailable = failed || onlineFailed
  const published = onlineFailed ? [] : data
  const live = published.map((p) => ({
    title: p.title,
    type: '博客',
    keywords: [p.summary, p.category, ...(p.columns ?? []), p.series, ...p.tags].join(' '),
    href: readUrl(p.slug),
  }))
  const online = new Set(published.map((p) => `/blog/${p.slug}/`))
  // 仅打开搜索框时拉取。保留静态索引兜底，避免隐藏的示例被重新列出。
  // 纯文章索引无需发起作品和素材请求。先确认当前站点提供相应栏目。
  const works = useRemote<WorksData>(
    open && index?.some((e) => e.type === '作品' || e.href === '/works/') ? '/api/works' : '',
  ).data
  const assets = useRemote<AssetsData>(
    open && index?.some((e) => e.type === '素材' || e.href === '/assets/') ? '/api/assets' : '',
  ).data
  const shadows = new Set([
    ...(works?.hidden_static_slugs || []).map((s) => '/works/' + s + '/'),
    ...(works?.items || []).map((p) => '/works/' + p.slug + '/'),
    ...(assets?.hidden_static_ids || []).map((s) => '/assets/#' + s),
    ...(assets?.items || []).map((a) => '/assets/#' + a.id),
  ])
  const local = [
    ...(works?.items || []).map((p) => ({
      title: p.name,
      href: '/works/view/?slug=' + encodeURIComponent(p.slug),
      type: '作品',
      keywords: [p.subtitle, p.summary, p.kind_label, ...p.tags].join(' '),
    })),
    ...(assets?.items || []).map((a) => ({
      title: a.name,
      href: '/assets/#' + encodeURIComponent(a.id),
      type: '素材',
      keywords: a.category,
    })),
    ...(index ?? navigationEntries).filter((x) => !shadows.has(x.href)),
  ]
  const filtered = [
    ...local.filter((e) => e.type === '作品'),
    ...live,
    ...local.filter((e) => e.type !== '作品' && !online.has(e.href)),
  ].filter((e) => `${e.title} ${e.type} ${e.keywords}`.toLowerCase().includes(query.toLowerCase().trim()))
  // 在线文章会插入、替换归档，选中链接仍在时跟随链接，否则收敛到最近的有效行。
  const match = filtered.findIndex((entry) => entry.href === selection.href)
  const active = match >= 0 ? match : Math.max(0, Math.min(selection.index, filtered.length - 1))
  const activeHref = filtered[active]?.href ?? ''
  const close = () => {
    show(false)
    setQuery('')
    select({ href: '', index: 0 })
  }
  useEffect(() => {
    function keydown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        if (!document.querySelector('dialog[open]')) show(true)
      }
    }
    window.addEventListener('keydown', keydown)
    document.addEventListener('astro:before-preparation', close)
    return () => {
      window.removeEventListener('keydown', keydown)
      document.removeEventListener('astro:before-preparation', close)
    }
  }, [])
  useEffect(() => {
    if (open) unlock('signal')
  }, [open])
  useEffect(() => {
    if (!open) return
    if (selection.href && (activeHref !== selection.href || active !== selection.index)) {
      select({ href: activeHref, index: active })
      return
    }
    if (activeHref) document.getElementById(`hit-${active}`)?.scrollIntoView({ block: 'nearest' })
  }, [active, activeHref, selection, open])
  return (
    <>
      <button
        className="search-trigger icon-button"
        aria-label="站内搜索 Ctrl K"
        title="站内搜索 (Ctrl / ⌘ + K)"
        onClick={() => show(true)}
      >
        <Search size={18} />
        <kbd>Ctrl K</kbd>
      </button>
      {open && (
        <Dialog title="站内搜索" close={close} variant="search-modal">
          <div className="search-box">
            <Search size={19} />
            <input
              data-initial
              aria-label="搜索关键词"
              value={query}
              placeholder="搜索作品、素材、文章…"
              onChange={(e) => {
                setQuery(e.target.value)
                select({ href: '', index: 0 })
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || !filtered.length) return
                if (e.key === 'Enter') {
                  e.preventDefault()
                  document.getElementById(`hit-${active}`)?.click()
                }
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                  e.preventDefault()
                  const index =
                    (active + (e.key === 'ArrowDown' ? 1 : -1) + filtered.length) % filtered.length
                  select({ index, href: filtered[index].href })
                }
              }}
            />
          </div>
          {(loading || unavailable) && (
            <p role="status" className={filtered.length ? 'sync-info' : 'sync-info empty'}>
              {loading && (onlineLoading ? '正在同步在线文章…' : '正在读取搜索结果…')}
              {unavailable && (
                <>
                  {failed && onlineFailed
                    ? '搜索索引和在线文章暂不可用，仍可搜索页面导航。'
                    : failed
                      ? '搜索索引暂不可用，仍可搜索页面导航和在线文章。'
                      : '在线文章暂不可用，当前仅检索本地内容。'}{' '}
                  <button
                    type="button"
                    onClick={() => {
                      if (failed) setRetry((n) => n + 1)
                      if (onlineFailed) void reloadOnline()
                    }}
                  >
                    重试
                  </button>
                </>
              )}
            </p>
          )}
          <div className="hits">
            {filtered.map((e, i) => (
              <a
                key={e.href}
                href={e.href}
                onClick={(event) => {
                  const link = event.currentTarget
                  // 同页只换素材锚点时，交给浏览器触发 hashchange，供画廊同步选择。
                  if (
                    link.hash &&
                    link.pathname === location.pathname &&
                    !event.metaKey &&
                    !event.ctrlKey &&
                    !event.shiftKey &&
                    !event.altKey
                  ) {
                    event.preventDefault()
                    close()
                    location.hash = link.hash
                  }
                }}
                id={`hit-${i}`}
                className={active === i ? 'selected' : ''}
              >
                <span>{e.type}</span>
                {e.title}
                <ArrowUpRight size={16} />
              </a>
            ))}
            {!filtered.length && !loading && !unavailable && (
              <p className="empty">没有匹配项，试试「游戏」或「简历」。</p>
            )}
          </div>
          <p className="hint">↑ ↓ 选择　Enter 打开　Esc 关闭</p>
        </Dialog>
      )}
    </>
  )
}
