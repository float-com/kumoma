import { ArrowLeft, ArrowRight, LibraryBig } from 'lucide-react'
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
    <nav className="serial" aria-label="系列连载">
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
