import { useState } from 'react'
import { Search } from 'lucide-react'
import PostList, { type Post } from './PostList'

export default function BlogFilter({ posts }: { posts: Post[] }) {
  const [category, setCategory] = useState('全部')
  const [tag, setTag] = useState('')
  const [query, setQuery] = useState('')
  const tags = Array.from(new Set(posts.flatMap((p) => p.tags)))
  const results = posts.filter(
    (p) =>
      (category === '全部' || category === p.category) &&
      (!tag || p.tags.includes(tag)) &&
      [p.title, p.summary, p.category, p.series, ...p.tags]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  )
  return (
    <>
      <div className="blog-tools">
        <div className="filters" role="group" aria-label="文章分类">
          {['全部', ...new Set(posts.map((p) => p.category))].map((c) => (
            <button key={c} className="cut" aria-pressed={category === c} onClick={() => setCategory(c)}>
              {c}
            </button>
          ))}
        </div>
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
