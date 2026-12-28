import { siteDate } from '../../lib/siteDate.ts'
import { useEffect, useState } from 'react'
import { ArrowUpRight, CalendarDays, Clock3, List, RotateCw } from 'lucide-react'
import { presets, type PublishedPost } from '../../lib/api'
import { site } from '../../config/site'
import { projects, kinds } from '../../config/projects'
import { useRemote } from '../../lib/remote'
import { recordView } from '../../lib/metrics'
import { words, readUrl, validSlug, type Listing } from '../../lib/articles'
import type { Heading } from '../../lib/markdown'
import { fragmentText } from '../../lib/headingAnchors'
import Conversation from './Conversation'
import MarkdownView from './MarkdownView'
import SeriesLinks from './SeriesLinks'

function Contents({ items }: { items: Heading[] }) {
  const [active, setActive] = useState('')
  useEffect(() => {
    const update = () => {
      let selected = items[0]?.id
      for (const { id } of items) {
        const node = document.getElementById(id)
        if (node && node.getBoundingClientRect().top < 185) selected = id
      }
      setActive(selected || '')
    }
    if (location.hash) {
      const name = fragmentText(location.hash)
      const anchor = document.getElementById(name)
      if (anchor?.matches('.online-markdown :is(h1,h2,h3,h4,h5,h6)')) anchor.scrollIntoView()
      else if (/^section-\d+$/.test(name)) {
        // 兼容之前分享出去的数字目录链接。
        const legacy = items[Number(name.slice(8)) - 1]
        if (legacy) document.getElementById(legacy.id)?.scrollIntoView()
      }
    }
    update()
    window.addEventListener('scroll', update, { passive: true })
    window.addEventListener('resize', update)
    return () => {
      window.removeEventListener('scroll', update)
      window.removeEventListener('resize', update)
    }
  }, [items])
  if (!items.length) return null
  return (
    <aside className="panel toc">
      <h2>
        <List size={18} />
        文章目录
      </h2>
      {items.map((item) => (
        <a
          key={item.id}
          className={(item.sub ? 'sub ' : '') + (active === item.id ? 'active' : '')}
          href={'#' + item.id}
        >
          {item.text}
        </a>
      ))}
    </aside>
  )
}

export default function OnlineReader({ posts }: { posts: Listing[] }) {
  const [slug, setSlug] = useState<string>()
  const [headings, setHeadings] = useState<Heading[]>([])
  useEffect(() => {
    setSlug(new URLSearchParams(location.search).get('slug')?.trim() || '')
  }, [])
  const valid = !!slug && validSlug(slug)
  const {
    data: post,
    error,
    reload,
  } = useRemote<PublishedPost>(valid ? '/api/posts/' + encodeURIComponent(slug) : '')
  const local = posts.find((p) => p.slug === slug)
  useEffect(() => {
    if (!post || post.is_static) return
    document.title = post.title + ' · ' + site.name + ' · ' + site.brand
    recordView(readUrl(post.slug), 'blog', post.title)
  }, [post])
  if (!post || post.is_static)
    return (
      <section className="panel reader-state">
        <div className="code-label">
          <b>LIB.03</b>
          <span>//</span> JOURNAL
        </div>
        <h1>
          {post?.is_static
            ? '这篇文章已静态归档'
            : error
              ? '暂时读不到这篇文章'
              : slug !== undefined && !valid
                ? '请选择要阅读的文章'
                : '正在翻开手记…'}
        </h1>
        <p role="status">
          {error || (!valid && slug !== undefined ? '请通过博客列表里的文章链接进入。' : '')}
        </p>
        <div className="actions">
          {error && (
            <button className="btn outline" onClick={reload}>
              <RotateCw size={15} />
              重试
            </button>
          )}
          <a className="btn primary cut" href={local?.href || '/blog/'}>
            {local ? '阅读静态归档' : '打开博客列表'}
          </a>
        </div>
      </section>
    )
  const count = words(post.content_md)
  const related = projects.filter((p) => post.related_projects.includes(p.slug))
  return (
    <div className="article-grid">
      <article className="article panel" data-preset={post.style_preset}>
        <div className="tags">
          <span className="chip">{post.category}</span>
          {post.tags.map((t) => (
            <span key={t} className="mono">
              # {t}
            </span>
          ))}
          <small className="preset-label" data-style={post.style_preset}>
            {presets[post.style_preset]}
          </small>
        </div>
        <h1>{post.title}</h1>
        <div className="meta">
          <CalendarDays size={16} />
          <time dateTime={post.created_at}>{siteDate(post.created_at)}</time>
          <span>{count} 字</span>
          <Clock3 size={16} />约 {Math.max(1, Math.ceil(count / 350))} 分钟
        </div>
        {post.migrated_from && (
          <div className="migrated">
            原载于 {post.migrated_from}
            {post.original_url && (
              <a href={post.original_url} rel="noreferrer">
                查看原文 ↗
              </a>
            )}
          </div>
        )}
        {post.summary && <p className="lead-summary">{post.summary}</p>}
        {post.cover && <img className="article-cover" src={post.cover} alt="" referrerPolicy="no-referrer" />}
        {post.series && <SeriesLinks series={post.series} slug={post.slug} posts={posts} />}
        <MarkdownView text={post.content_md} preset={post.style_preset} headings={setHeadings} />
        {related.length > 0 && (
          <section className="related-works">
            <h2>关联作品</h2>
            <div>
              {related.map((p) => (
                <a className="project-link" key={p.slug} href={'/works/' + p.slug + '/'}>
                  <img
                    src={p.cover}
                    alt=""
                    loading="lazy"
                    width={76}
                    height={57}
                    referrerPolicy="no-referrer"
                  />
                  <div>
                    <small className="mono">{kinds[p.kind]}</small>
                    <strong>{p.kind === 'game' ? p.subtitle : p.name}</strong>
                  </div>
                  <ArrowUpRight size={17} />
                </a>
              ))}
            </div>
          </section>
        )}
        <Conversation key={post.slug} slug={post.slug} initialLikes={post.likes} />
      </article>
      <Contents items={headings} />
    </div>
  )
}
