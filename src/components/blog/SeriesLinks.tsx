import { ArrowLeft, ArrowRight, LibraryBig } from 'lucide-react'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useRemote } from '../../lib/remote'
import { mergePosts, type Listing } from '../../lib/articles'
import type { PostSummary } from '../../lib/api'

export default function SeriesLinks({
  posts,
  series,
  slug,
}: {
  posts: Listing[]
  series: string
  slug: string
}) {
  const { data } = useRemote<PostSummary[]>('/api/posts')
  // 顶部定位和文末目录使用同一次合并的结果，静态文章只需挂载一个系列组件。
  const [marker, setMarker] = useState<HTMLElement | null>(null)
  useEffect(() => {
    setMarker(document.querySelector<HTMLElement>('[data-series-position]'))
  }, [])
  const items = mergePosts(posts, data)
    .filter((p) => p.series === series)
    .sort(
      (a, b) =>
        (a.seriesOrder ?? Infinity) - (b.seriesOrder ?? Infinity) ||
        a.timestamp - b.timestamp ||
        a.slug.localeCompare(b.slug),
    )
  const position = items.findIndex((p) => p.slug === slug)
  if (position < 0) return null
  const previous = items[position - 1],
    next = items[position + 1]
  return (
    <nav className="serial" id="article-series" aria-label="系列连载">
      {marker &&
        createPortal(
          <a className="series-jump" href="#article-series">
            连载 {position + 1} / {items.length}
          </a>,
          marker,
        )}
      <div className="section-head">
        <strong>
          <LibraryBig size={18} />
          {series}
        </strong>
        <span className="mono">
          系列连载　{position + 1} / {items.length}
        </span>
      </div>
      <ol>
        {items.map((item, i) => (
          <li key={item.slug}>
            <a href={item.href} aria-current={i === position ? 'page' : undefined}>
              <span className="mono">{String(i + 1).padStart(2, '0')}</span>
              {item.title}
              {i === position && <small>本篇</small>}
            </a>
          </li>
        ))}
      </ol>
      {(previous || next) && (
        <div className="serial-switch">
          {previous && (
            <a className="more" href={previous.href}>
              <ArrowLeft size={15} />
              系列上一篇
            </a>
          )}
          {next && (
            <a className="more serial-next" href={next.href}>
              系列下一篇
              <ArrowRight size={15} />
            </a>
          )}
        </div>
      )}
    </nav>
  )
}
