import { useEffect, useState } from 'react'
import { navigate } from 'astro:transitions/client'
import { ChevronDown, Search, Shuffle } from 'lucide-react'
import { useRemote, useStudioPreview } from '../../lib/remote'
import { columnsOf, readUrl, mergePosts, filterPosts } from '../../lib/articles'
import { siteDate } from '../../lib/siteDate'
import type { EditorEntry, PostSummary } from '../../lib/api'
import PostList, { type Post } from './PostList'

const batch = 30

export default function BlogFilter({ posts: staticPosts }: { posts: Post[] }) {
  const { data, error, reload } = useRemote<PostSummary[]>('/api/posts')
  const studio = useStudioPreview<EditorEntry[]>('/api/studio/posts')
  const privateEntries = studio.data?.filter((entry) => entry.status === 'private') ?? []
  const [privateOnly, setPrivateOnly] = useState(false)
  const viewingPrivate = privateOnly && privateEntries.length > 0
  const posts: Post[] = viewingPrivate
    ? privateEntries.map((p) => ({
        title: p.title,
        slug: p.slug,
        href: readUrl(p.slug) + '&preview=studio',
        date: siteDate(p.updated_at),
        timestamp: Date.parse(p.updated_at),
        preset: p.style_preset,
        category: p.category || p.columns?.[0] || '未分类',
        columns: columnsOf(p),
        tags: p.tags || [],
        summary: p.summary || '',
        relatedProjects: [],
        series: undefined,
        seriesOrder: undefined,
        minutes: 0,
        words: 0,
      }))
    : mergePosts(staticPosts, data)
  const [shown, setShown] = useState(batch)
  const [expanded, setExpanded] = useState(false)
  const columns = [...new Set(posts.flatMap(columnsOf))]
  const [category, setCategory] = useState('')
  const [tag, setTag] = useState('')
  const [showTags, setShowTags] = useState(false)
  const [query, setQuery] = useState('')
  useEffect(() => {
    if (typeof location === 'undefined') return
    function restore() {
      const params = new URLSearchParams(location.search)
      setPrivateOnly(false)
      setCategory(params.get('category') || '')
      setTag(params.get('tag') || '')
      setQuery('')
      setShown(batch)
    }
    restore()
    if (typeof window === 'undefined') return
    window.addEventListener('popstate', restore)
    return () => window.removeEventListener('popstate', restore)
  }, [])

  function filter(nextCategory: string, nextTag: string) {
    setCategory(nextCategory)
    setTag(nextTag)
    setShown(batch)
    // 私密专栏及标签只存在组件内，不写入可复制的地址或浏览器历史。
    if (viewingPrivate || typeof history === 'undefined') return
    const url = new URL(location.href)
    for (const [key, val] of [['category', nextCategory], ['tag', nextTag]]) {
      if (val) url.searchParams.set(key, val)
      else url.searchParams.delete(key)
    }
    history.replaceState(history.state, '', url)
  }
  const tags = Array.from(new Set(posts.flatMap((p) => p.tags)))
  const results = filterPosts(posts, category, tag, query)
  return (
    <>
      <div className="blog-tools">
        <div
          className="filters"
          role="group"
          aria-label="文章分类"
          data-collapsed={columns.length > 5 && !expanded}
        >
          {privateEntries.length > 0 && (
            <button
              type="button"
              className="cut"
              aria-pressed={viewingPrivate}
              onClick={() => {
                setPrivateOnly(!viewingPrivate)
                filter('', '')
                setQuery('')
                setExpanded(false)
              }}
            >
              🔒 仅自己可见（{privateEntries.length}）
            </button>
          )}
          {['', ...columns].map((c, i) => (
            <button
              key={c}
              className="cut"
              aria-pressed={category === c}
              data-extra={i > 2}
              onClick={() => filter(c, tag)}
            >
              {c === '全部' ? '分类「全部」' : c || '全部'}
            </button>
          ))}
          {columns.length > 5 && (
            <button
              type="button"
              className="column-toggle"
              aria-expanded={expanded}
              onClick={() => setExpanded(!expanded)}
            >
              {expanded ? '收起专栏' : '展开全部专栏'}
            </button>
          )}
        </div>
        <label className="search-box">
          <Search size={18} />
          <input
            type="search"
            aria-label="搜索文章"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setShown(batch)
            }}
            placeholder="搜索文章…"
          />
        </label>
      </div>
      <div className="blog-refine">
        {tags.length >= 8 && (
          <button
            type="button"
            className="more tag-toggle"
            aria-expanded={showTags}
            aria-controls="article-tags"
            onClick={() => setShowTags(!showTags)}
          >
            标签筛选 · 已选 {tag ? 1 : 0}
            <ChevronDown size={15} aria-hidden="true" />
          </button>
        )}
        {posts.length > 1 && (
          <button
            type="button"
            className="more random-post-btn"
            title="随机挑一篇文章阅读"
            onClick={async () => {
              const pool = results.length ? results : posts
              const pick = pool[Math.floor(Math.random() * pool.length)]
              if (!pick) return
              try {
                await navigate(pick.href)
              } catch {
                location.assign(pick.href)
              }
            }}
          >
            <Shuffle size={15} />
            随手翻一篇
          </button>
        )}
        <div id="article-tags" className="tag-filter" role="group" aria-label="文章标签">
          {tags.map((t) => (
            <button
              key={t}
              className="chip foil"
              aria-pressed={tag === t}
              onClick={() => filter(category, t === tag ? '' : t)}
            >
              # {t}
            </button>
          ))}
        </div>
      </div>
      {error && (
        <p className="sync-info">
          在线文章暂时无法同步，静态文章仍可阅读。{' '}
          <button type="button" onClick={reload}>
            重新连接
          </button>
        </p>
      )}
      <section className="panel blog-results">
        <PostList posts={results.slice(0, shown)} />
        {results.length > shown && (
          <div className="blog-more">
            <button className="btn outline" type="button" onClick={() => setShown(shown + batch)}>
              加载更多（剩余 {results.length - shown} 篇）
            </button>
            <button className="more" type="button" onClick={() => setShown(results.length)}>
              展开全部
            </button>
          </div>
        )}
        {!results.length && (
          <div className="empty">
            没有匹配的文章。
            <button
              onClick={() => {
                filter('', '')
                setQuery('')
                setShowTags(false)
              }}
            >
              清空筛选
            </button>
          </div>
        )}
      </section>
    </>
  )
}
