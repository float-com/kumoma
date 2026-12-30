import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, BookOpen, ChevronDown } from 'lucide-react'
import { defaultColumn, description, type Volume } from '../../lib/columns'
import { ColumnCover, VolumeLabel } from './ColumnCover'

type Props = { books: Volume[]; category: string; select: (name: string) => void; children?: ReactNode; loading?: boolean }

export default function Bookshelf({ books, category, select, children, loading }: Props) {
  const [expanded, setExpanded] = useState(false)
  const strip = useRef<HTMLDivElement>(null)
  const current = books.find((book) => book.name === category)
  const index = books.findIndex((book) => book.name === category)
  const first = books[0]?.name
  const initial = useRef({ first, settled: false, manual: false })
  const start = useRef<{ id: number; x: number; y: number } | null>(null)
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
    const restore = () => { initial.current.manual = true }
    window.addEventListener('popstate', restore)
    return () => window.removeEventListener('popstate', restore)
  }, [])
  useEffect(() => {
    if (index < 0 || !strip.current) return
    const rail = strip.current
    if (rail.scrollWidth <= rail.clientWidth) {
      if (index >= 4) setExpanded(true)
      return
    }
    const active = rail.querySelector<HTMLElement>('[aria-pressed="true"]')
    if (active) rail.scrollLeft += active.getBoundingClientRect().left - rail.getBoundingClientRect().left - 2
  }, [index])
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
        onClick={() => select(book.name)}
      >
        <VolumeLabel book={book} number={i + 1} />
      </button>
    )
  }
  return (
    <section className="bookshelf" aria-label="专栏书架">
      <div className="shelf-top">
        <h2>
          <BookOpen size={17} />
          专栏书架
        </h2>
        <button type="button" className="shelf-reset" aria-pressed={!category} onClick={() => select('')}>
          全部文章
        </button>
        {children}
        {books.length > 4 && (
          <button
            className="more shelf-toggle"
            type="button"
            aria-expanded={expanded}
            aria-controls="shelf-rest"
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? '收起专栏' : '全部专栏 (' + books.length + ')'} <ChevronDown size={16} />
          </button>
        )}
      </div>
      {books.length > 0 && (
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
            <div id="shelf-rest" className="shelf-fold" data-expanded={expanded}>
              <div className="shelf-row">{books.slice(4).map((book, i) => volume(book, i + 4))}</div>
            </div>
          )}
        </div>
      )}
      {category && (
        <div className="shelf-banner">
          <ColumnCover book={current ?? defaultColumn(category)} />
          <div>
            <strong>
              {category} · {current?.count ?? 0} 篇
            </strong>
            {current && <p>{description(current)}</p>}
          </div>
          <button className="more" type="button" onClick={() => select('')}>
            <ArrowLeft size={14} />
            返回全部文章
          </button>
        </div>
      )}
    </section>
  )
}
