import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { navigate } from 'astro:transitions/client'
import { Search, Shuffle } from 'lucide-react'
import { isDemo, isPersonal } from '../../config/mode'
import { useRemote, useStudioPreview } from '../../lib/remote'
import { useLiveSetting } from '../../lib/useLiveSetting'
import { columnsOf, readUrl, mergePosts, filterPosts } from '../../lib/articles'
import { filterUrl, readFilters, tagCounts, toggleTag } from '../../lib/blogFilters'
import { volumes, type Shelf } from '../../lib/columns'
import { siteDate, siteInstant } from '../../lib/siteDate'
import type { EditorEntry, PostSummary } from '../../lib/api'
import PostList, { type Post } from './PostList'
import Bookshelf from './Bookshelf'
import TagPicker from './TagPicker'
import RemoteNotice from '../layout/RemoteNotice'

const batch = 30

export default function BlogFilter({ posts: staticPosts }: { posts: Post[] }) {
  const remote = useRemote<PostSummary[]>('/api/posts')
  const { data, error, reload, loading } = remote
  const settings = useLiveSetting<Shelf>('columns')
  const studio = useStudioPreview<EditorEntry[]>('/api/studio/posts')
  const privateEntries = useMemo(
    () => studio.data?.filter((p) => p.status === 'private') ?? [],
    [studio.data],
  )
  const [privateOnly, setPrivateOnly] = useState(false)
  const viewingPrivate = privateOnly && privateEntries.length > 0
  const posts: Post[] = useMemo(
    () =>
      viewingPrivate
        ? privateEntries.map((p) => ({
            title: p.title,
            slug: p.slug,
            href: readUrl(p.slug) + '&preview=studio',
            date: siteDate(p.updated_at),
            timestamp: siteInstant(p.updated_at).getTime(),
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
        : mergePosts(staticPosts, data),
    [viewingPrivate, privateEntries, staticPosts, data],
  )
  const group = useRef('')
  const restoreScroll = useRef<ScrollToOptions | null>(null)
  const [shown, setShown] = useState(batch)
  const [filter, setFilter] = useState({ category: '', tags: [] as string[] })
  const [query, setQuery] = useState('')
  const { category, tags: selectedTags } = filter
  const books = useMemo(() => volumes(posts, settings.data?.items), [posts, settings.data])
  const scoped = useMemo(() => (category ? filterPosts(posts, category, [], '') : posts), [posts, category])
  const counts = useMemo(() => tagCounts(scoped, selectedTags), [scoped, selectedTags])
  const results = filterPosts(scoped, '', selectedTags, query)
  const noPosts = isPersonal && !posts.length

  function switchView(own = false) {
    setPrivateOnly(own)
    setFilter(readFilters(own || typeof location === 'undefined' ? '' : location.search))
    setQuery('')
    setShown(batch)
  }
  useEffect(() => {
    const restore = () => switchView()
    restore()
    if (typeof window === 'undefined') return
    // 只接管同一次进入列表后产生的筛选历史。跨页、其它参数或锚点变化仍交给 Astro。
    const base = location.href && filterUrl(location.href, '', []).href
    group.current = globalThis.history?.state?.kumomaBlog || ''
    let pending: DocumentEventMap['astro:before-preparation'] | undefined
    function preparing(event: DocumentEventMap['astro:before-preparation']) {
      pending = event
    }
    function local(event: Event) {
      // 如果文章仍在加载，允许 Astro 取消该次导航，避免迟到的页面覆盖回退结果。
      if (pending && !pending.defaultPrevented && !pending.signal.aborted) return
      const state = history.state
      if (
        event.defaultPrevented ||
        !group.current ||
        state?.kumomaBlog !== group.current ||
        filterUrl(location.href, '', []).href !== base
      ) return
      event.preventDefault()
      restoreScroll.current = { top: state.scrollY, left: state.scrollX, behavior: 'instant' }
      restore()
    }
    const doc = globalThis.document
    doc?.addEventListener('astro:before-preparation', preparing)
    doc?.addEventListener('kumoma:before-traverse', local)
    window.addEventListener('popstate', restore)
    return () => {
      doc?.removeEventListener('astro:before-preparation', preparing)
      doc?.removeEventListener('kumoma:before-traverse', local)
      window.removeEventListener('popstate', restore)
    }
  }, [])
  useLayoutEffect(() => {
    if (!restoreScroll.current) return
    window.scrollTo(restoreScroll.current)
    restoreScroll.current = null
  }, [filter])
  useEffect(() => {
    if (privateOnly && !viewingPrivate) switchView()
  }, [privateOnly, viewingPrivate])

  function update(category: string, tags: string[]) {
    setFilter({ category, tags })
    setShown(batch)
    // 私密专栏及标签不进入 URL。退出后从原网址恢复公开筛选。
    if (privateOnly || typeof history === 'undefined') return
    const url = filterUrl(location.href, category, tags)
    if (url.href === location.href) return
    // 同组共享 Astro 的页面索引，不伪造新路由，也不把筛选词写入 state。
    group.current ||= crypto.randomUUID?.() ?? String(performance.timeOrigin + performance.now())
    history.replaceState({
      ...history.state, kumomaBlog: group.current, scrollX: window.scrollX, scrollY: window.scrollY,
    }, '')
    history.pushState(history.state, '', url)
  }
  return (
    <>
      <Bookshelf
        key={String(viewingPrivate)}
        books={books}
        loading={loading || settings.loading}
        category={category}
        select={(name) => {
          // 初次选书支持组合筛选；换书或退出聚焦时，清除上一个专栏内的筛选。
          if (category && category !== name) {
            setQuery('')
            update(name, [])
          } else update(name, selectedTags)
        }}
      >
        {privateEntries.length > 0 && (
          <button
            type="button"
            className="shelf-own"
            aria-pressed={viewingPrivate}
            onClick={() => switchView(!viewingPrivate)}
          >
            🔒 仅自己可见（{privateEntries.length}）
          </button>
        )}
      </Bookshelf>
      <div className="blog-tools">
        <label className="search-box">
          <Search size={17} />
          <input
            type="search"
            aria-label="搜索文章"
            value={query}
            placeholder="搜索文章…"
            onChange={(e) => {
              setQuery(e.target.value)
              setShown(batch)
            }}
          />
        </label>
        <TagPicker
          key={String(viewingPrivate) + category}
          counts={counts}
          selected={selectedTags}
          toggle={(tag) => update(category, toggleTag(selectedTags, tag))}
        />
        {scoped.length > 1 && (
          <button
            type="button"
            className="more random-post-btn"
            title="随机挑一篇文章阅读"
            onClick={async () => {
              const pool = results.length ? results : scoped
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
      </div>
      {selectedTags.length > 0 && (
        <div className="tag-matches">
          <span role="status">
            已选 {selectedTags.length} 个标签 · 同时匹配 {results.length} 篇
          </span>
          <button className="more" type="button" onClick={() => update(category, [])}>
            清空标签
          </button>
        </div>
      )}
      {isDemo && error && (
        <p className="sync-info">
          在线文章暂时无法同步，静态文章仍可阅读。{' '}
          <button type="button" onClick={reload}>
            重新连接
          </button>
        </p>
      )}
      <section className="panel blog-results">
        {noPosts ? (
          <RemoteNotice remote={remote} label="公开文章">还没有公开文章，稍后再来看看吧。</RemoteNotice>
        ) : (
          <PostList posts={results.slice(0, shown)} />
        )}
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
        {!noPosts && !results.length && (
          <div className="empty">
            没有匹配的文章。
            <button
              onClick={() => {
                update('', [])
                setQuery('')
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
