import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, BookOpen, ChevronDown } from 'lucide-react'
import { defaultColumn, description, type Volume } from '../../lib/columns'
import { ColumnCover, VolumeLabel } from './ColumnCover'

const shelfKey = 'kumoma-shelf-expanded'

type Props = { books: Volume[]; category: string; select: (name: string) => void; children?: ReactNode; loading?: boolean }

export default function Bookshelf({ books, category, select, children, loading }: Props) {
  const [{ expanded, animate }, setFold] = useState({ expanded: false, animate: false })
  const [switching, setSwitching] = useState(false)
  const strip = useRef<HTMLDivElement>(null)
  const shelf = useRef<HTMLElement>(null)
  const index = books.findIndex((book) => book.name === category)
  const current = books[index]
  const focus = category ? current ?? defaultColumn(category) : null
  const first = books[0]?.name
  const initial = useRef({ first, settled: false, manual: false })
  const start = useRef<{ id: number; x: number; y: number } | null>(null)
  // 服务端与水合首帧保持一致。只在手动操作时播放展开动画、写入会话偏好。
  useLayoutEffect(() => {
    try {
      if (typeof sessionStorage !== 'undefined' && sessionStorage.getItem(shelfKey) === '1') {
        setFold({ expanded: true, animate: false })
      }
    } catch {
      // 浏览器限制存储时沿用默认收起状态。
    }
  }, [])
  function toggleShelf() {
    setFold({ expanded: !expanded, animate: true })
    try {
      if (typeof sessionStorage !== 'undefined') sessionStorage.setItem(shelfKey, expanded ? '0' : '1')
    } catch {
      // 写入失败也不影响本页操作。
    }
  }
  useLayoutEffect(() => {
    const rail = strip.current
    const state = initial.current
    if (!rail || state.settled) return
    if (category || document.documentElement.dataset.historyRestore) state.manual = true
    // 两个异步来源可能分开到达。Chrome 会把原来吸附的 DOM 节点重新滚到最前。
    const changed = first !== state.first
    state.first = first
    state.settled = !loading
    if (!changed || state.manual || !matchMedia('(max-width: 760px)').matches) return
    // 先完成新布局的吸附计算，再在绘制前对齐首册。
    if (rail.scrollLeft) rail.scrollLeft = 0
  }, [first, category, loading])
  useEffect(() => {
    if (typeof window === 'undefined') return
    const restore = () => {
      initial.current.manual = true
      setSwitching(false)
    }
    // 同页筛选会在 ClientRouter 之前消费 popstate，选书面板也要跟随收起。
    const doc = globalThis.document
    doc?.addEventListener('kumoma:before-traverse', restore)
    window.addEventListener('popstate', restore)
    return () => {
      doc?.removeEventListener('kumoma:before-traverse', restore)
      window.removeEventListener('popstate', restore)
    }
  }, [])
  useEffect(() => {
    if (!switching || index < 0 || !strip.current) return
    const rail = strip.current
    if (rail.scrollWidth <= rail.clientWidth) return
    const active = rail.querySelector<HTMLElement>('[aria-pressed="true"]')
    if (active) rail.scrollLeft += active.getBoundingClientRect().left - rail.getBoundingClientRect().left - 2
  }, [index, switching])
  function choose(name: string) {
    setSwitching(false)
    select(name)
    // 从长书架底部选书时，折叠前先让书架起点回到视口，避免直接落在文章列表中间。
    const section = shelf.current
    if (section && section.getBoundingClientRect().top < 0) {
      section.scrollIntoView({ block: 'start', behavior: 'instant' })
    }
  }
  function volume(book: Volume, i: number) {
    return (
      <button
        type="button"
        className="volume"
        data-ink={book.theme}
        key={book.name}
        aria-label={book.name + ' · ' + book.count + ' 篇'}
        title={book.name + ' · ' + description(book)}
        aria-pressed={book.name === category}
        onClick={() => choose(book.name)}
      >
        <VolumeLabel book={book} number={i + 1} />
      </button>
    )
  }
  return (
    <section ref={shelf} className="bookshelf" aria-label="专栏书架">
      {focus ? (
        <div className="shelf-banner" data-ink={focus.theme}>
          <ColumnCover book={focus} />
          <div className="shelf-caption">
            <div className="volume-meta">
              <BookOpen size={15} aria-hidden="true" />
              {current ? 'VOL. ' + String(index + 1).padStart(2, '0') : '专栏'}
              <span className="volume-count">{current?.count ?? 0} 篇</span>
            </div>
            <h2>{category}</h2>
            {current?.latest && (
              <span>
                最近更新 <time dateTime={current.latest}>{current.latest}</time>
              </span>
            )}
          </div>
          <p>{current ? description(current) : loading ? '正在翻开专栏…' : '当前没有可阅读的文章。'}</p>
          <div className="shelf-actions">
            {books.length > 0 && (
              <button
                className="more shelf-switch"
                type="button"
                aria-expanded={switching}
                onClick={() => setSwitching(!switching)}
              >
                切换专栏
                <ChevronDown size={16} aria-hidden="true" />
              </button>
            )}
            <button className="more shelf-return" type="button" onClick={() => choose('')}>
              <ArrowLeft size={14} aria-hidden="true" />
              返回全部文章
            </button>
            {children}
          </div>
        </div>
      ) : (
        <div className="shelf-top">
          <h2>
            <BookOpen size={17} />
            专栏书架
          </h2>
          <button type="button" className="shelf-reset" aria-pressed="true" onClick={() => select('')}>
            全部文章
          </button>
          {children}
          {books.length > 4 && (
            <button
              className="more shelf-toggle"
              type="button"
              aria-expanded={expanded}
              aria-controls="shelf-rest"
              onClick={toggleShelf}
            >
              {expanded ? '收起专栏' : '全部专栏 (' + books.length + ')'} <ChevronDown size={16} />
            </button>
          )}
        </div>
      )}
      {books.length > 0 && (!focus || switching) && (
        <div
          ref={strip}
          className="shelf-rail"
          onPointerDown={({ pointerId, clientX, clientY }) => {
            start.current = { id: pointerId, x: clientX, y: clientY }
          }}
          onPointerMove={({ pointerId, clientX, clientY }) => {
            const from = start.current
            if (!from || from.id !== pointerId) return
            const dx = Math.abs(clientX - from.x)
            if (dx > 10 && dx > Math.abs(clientY - from.y)) initial.current.manual = true
          }}
          onPointerUp={() => { start.current = null }}
          onPointerCancel={() => { start.current = null }}
          onScroll={(event) => {
            // 浏览器接管原生横滑后可能只收到 pointercancel 和 scroll。
            if (first === initial.current.first && event.currentTarget.scrollLeft > 0) initial.current.manual = true
          }}
          onWheel={(event) => {
            if (event.deltaX || event.shiftKey) initial.current.manual = true
          }}
          onKeyDown={(event) => {
            if (['ArrowLeft', 'ArrowRight', 'Home', 'End', 'Tab'].includes(event.key)) initial.current.manual = true
          }}
        >
          <div className="shelf-row">{books.slice(0, 4).map(volume)}</div>
          {books.length > 4 && (
            <div
              id="shelf-rest"
              className="shelf-fold"
              data-expanded={!!focus || expanded}
              style={animate ? undefined : { transition: 'none' }}
            >
              <div className="shelf-row">{books.slice(4).map((book, i) => volume(book, i + 4))}</div>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
