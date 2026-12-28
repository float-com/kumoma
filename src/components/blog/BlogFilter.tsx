import { useState } from 'react'
import { navigate } from 'astro:transitions/client'
import { Search, Shuffle } from 'lucide-react'
import { useRemote } from '../../lib/remote'
import { mergePosts, filterPosts } from '../../lib/articles'
import type { PostSummary } from '../../lib/api'
import PostList, { type Post } from './PostList'

export default function BlogFilter({ posts: staticPosts }: { posts: Post[] }) {
  const { data, error, reload } = useRemote<PostSummary[]>('/api/posts')
  const posts = mergePosts(staticPosts, data)
  const [category, setCategory] = useState('')
  const [tag, setTag] = useState('')
  const [query, setQuery] = useState('')
  const tags = Array.from(new Set(posts.flatMap((p) => p.tags)))
  const results = filterPosts(posts, category, tag, query)
  return (
    <>
      <div className="blog-tools">
        <div className="filters" role="group" aria-label="文章分类">
          {['', ...new Set(posts.map((p) => p.category).filter(Boolean))].map((c) => (
            <button key={c} className="cut" aria-pressed={category === c} onClick={() => setCategory(c)}>
              {c === '全部' ? '分类「全部」' : c || '全部'}
            </button>
          ))}
        </div>
        <div className="blog-tools-right">
          {posts.length > 1 && (
            <button
              type="button"
              className="btn outline random-post-btn"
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
          <label className="search-box">
            <Search size={18} />
            <input
              type="search"
              aria-label="搜索文章"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索文章…"
            />
          </label>
        </div>
      </div>
      <div className="tag-filter" role="group" aria-label="文章标签">
        {tags.map((t) => (
          <button
            key={t}
            className="chip foil"
            aria-pressed={tag === t}
            onClick={() => setTag(t === tag ? '' : t)}
          >
            # {t}
          </button>
        ))}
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
        <PostList posts={results} />
        {!results.length && (
          <div className="empty">
            没有匹配的文章。
            <button
              onClick={() => {
                setTag('')
                setCategory('全部')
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
