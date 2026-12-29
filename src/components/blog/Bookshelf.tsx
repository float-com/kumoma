import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, BookOpen, ChevronDown } from 'lucide-react'
import { defaultColumn, description, type Volume } from '../../lib/columns'
import { ColumnCover, VolumeLabel } from './ColumnCover'

type Props = { books: Volume[]; category: string; select: (name: string) => void; children?: ReactNode }

export default function Bookshelf({ books, category, select, children }: Props) {
  const [expanded, setExpanded] = useState(false)
  const strip = useRef<HTMLDivElement>(null)
  const current = books.find((book) => book.name === category)
  const index = books.findIndex((book) => book.name === category)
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
        <div ref={strip} className="shelf-rail">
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
