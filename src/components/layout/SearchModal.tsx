import { useEffect, useState } from 'react'
import { ArrowUpRight, Search } from 'lucide-react'
import { useRemote } from '../../lib/remote'
import { readUrl } from '../../lib/articles'
import type { PostSummary } from '../../lib/api'
import { unlock } from '../../lib/feedback'
import Dialog from './Dialog'
import { projects } from '../../config/projects'

export type SearchItem = { title: string; type: string; keywords: string; href: string }

// 作品索引由搜索组件和作品集共享，避免把所有游戏名称写入每一页的顶栏 HTML。
const works: SearchItem[] = projects.map((p) => ({
  title: p.name,
  type: '作品',
  href: `/works/${p.slug}/`,
  keywords: [p.subtitle, p.summary, ...p.tags].join(' '),
}))

export default function SearchModal({ entries }: { entries: SearchItem[] }) {
  const [open, show] = useState(false)
  const [query, setQuery] = useState('')
  const [selection, select] = useState({ href: '', index: 0 })
  const { data = [] } = useRemote<PostSummary[]>(open ? '/api/posts' : '')
  const live = data.map((p) => ({
    title: p.title,
    type: '博客',
    keywords: [p.summary, p.category, p.series, ...p.tags].join(' '),
    href: readUrl(p.slug),
  }))
  const local = entries.filter((e) => !data.some((p) => e.href === `/blog/${p.slug}/`))
  const filtered = [...works, ...live, ...local].filter((e) =>
    `${e.title} ${e.type} ${e.keywords}`.toLowerCase().includes(query.toLowerCase().trim()),
  )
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
    if (activeHref !== selection.href || active !== selection.index) {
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
            {!filtered.length && <p className="empty">没有匹配项，试试「游戏」或「Rust」。</p>}
          </div>
          <p className="hint">↑ ↓ 选择　Enter 打开　Esc 关闭</p>
        </Dialog>
      )}
    </>
  )
}
