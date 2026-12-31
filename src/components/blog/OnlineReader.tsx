import { siteDate } from '../../lib/siteDate.ts'
import { useEffect, useState } from 'react'
import { ArrowUpRight, CalendarDays, Clock3, RotateCw } from 'lucide-react'
import { presets, type PublishedPost } from '../../lib/api'
import { site } from '../../config/site'
import { mergeWorks, workCategory, workTitle, type WorksData } from '../../lib/showcase'
import { useRemote, useStudioPreview } from '../../lib/remote'
import { imageReferrerPolicy } from '../../lib/mediaPolicy'
import { recordView } from '../../lib/metrics'
import {
  categoryUrl,
  columnsOf,
  publicationDate,
  words,
  readUrl,
  validSlug,
  type Listing,
} from '../../lib/articles'
import { readBookmark, removeBookmark, watchBookmark } from '../../lib/bookmark'
import type { Heading } from '../../lib/markdown'
import Conversation from './Conversation'
import { ArticleLicense, ArticleTopbar } from './ArticleTools'
import Contents, { useReadingDetails } from './Contents'
import MarkdownView from './MarkdownView'
import SeriesLinks from './SeriesLinks'

function ArticleIntro({ post }: { post: PublishedPost }) {
  const ref = useReadingDetails()
  return (
    <details ref={ref} className="article-intro">
      <summary>{post.summary && post.cover ? '摘要与封面' : post.summary ? '查看摘要' : '查看封面'}</summary>
      {post.summary && <p className="lead-summary">{post.summary}</p>}
      {post.cover && (
        <img
          className="article-cover"
          referrerPolicy={imageReferrerPolicy(post.cover)}
          src={post.cover}
          alt=""
        />
      )}
    </details>
  )
}

export default function OnlineReader({ posts }: { posts: Listing[] }) {
  const [slug, setSlug] = useState<string>()
  const [headings, setHeadings] = useState<Heading[]>([])
  const [wide, setWide] = useState(false)
  const [missingMark, setMissingMark] = useState<'none' | 'saved' | 'removed' | 'temporary'>('none')
  useEffect(() => {
    setSlug(new URLSearchParams(location.search).get('slug')?.trim() || '')
  }, [])
  const valid = !!slug && validSlug(slug)
  const { data, error, status, reload } = useRemote<PublishedPost>(
    valid ? '/api/posts/' + encodeURIComponent(slug) : '',
  )
  const requested = valid && new URLSearchParams(location.search).get('preview') === 'studio'
  const preview = useStudioPreview<PublishedPost>(
    valid && (status === 404 || requested) ? '/api/studio/posts/' + encodeURIComponent(slug) : '',
  )
  const visible = data?.status === 'published' && data.slug === slug ? data : undefined
  const post = preview.data && preview.data.slug === slug ? preview.data : visible
  const restricted = post?.status === 'private' || post?.status === 'draft'
  const works = useRemote<WorksData>(post?.related_projects?.length ? '/api/works' : '')
  const local = posts.find((p) => p.slug === slug)
  useEffect(() => {
    if (status !== 404 || !slug || restricted) {
      setMissingMark('none')
      return
    }
    return watchBookmark((mark) => setMissingMark(mark?.slug === slug ? 'saved' : 'none'))
  }, [status, slug, restricted])
  function forgetMissing() {
    // 另一标签可能刚夹住了新文章，删除前再次核对。
    if (status !== 404 || !slug || readBookmark()?.slug !== slug) return
    setMissingMark(removeBookmark() ? 'removed' : 'temporary')
  }
  useEffect(() => {
    if (!visible || visible.is_static || restricted) return
    document.title = visible.title + ' · ' + site.name + ' · ' + site.brand
    recordView(readUrl(visible.slug), 'blog', visible.title)
  }, [visible, restricted])
  if (!post || post.is_static)
    return (
      <>
        <ArticleTopbar hasToc={false} />
        <section className="panel reader-state">
          <div className="code-label">
            <b>LIB.03</b>
            <span>//</span> JOURNAL
          </div>
          <h1>
            {post?.is_static
              ? '这篇文章已静态归档'
              : error && !preview.loading
                ? '暂时读不到这篇文章'
                : slug !== undefined && !valid
                  ? '请选择要阅读的文章'
                  : '正在翻开手记…'}
          </h1>
          <p role="status">
            {!preview.loading &&
              (error || (!valid && slug !== undefined ? '请通过博客列表里的文章链接进入。' : ''))}
            {status === 404 && missingMark === 'saved' && ' 这篇文章的书签可能已失效。'}
            {status === 404 && missingMark === 'removed' && ' 已移除本机书签。'}
            {status === 404 && missingMark === 'temporary' && ' 本机存储受限，仅在本页取下了书签。'}
          </p>
          <div className="actions">
            {error && !preview.loading && (
              <button className="btn outline" onClick={reload}>
                <RotateCw size={15} />
                重试
              </button>
            )}
            {status === 404 && missingMark === 'saved' && (
              <button type="button" className="btn outline" data-music-control="" onClick={forgetMissing}>
                移除本机书签
              </button>
            )}
            <a className="btn primary cut" href={local?.href || '/blog/'}>
              {local ? '阅读静态归档' : '打开博客列表'}
            </a>
          </div>
        </section>
      </>
    )
  const count = words(post.content_md)
  const published = publicationDate(post)
  const related = mergeWorks(works.data).filter((p) => post.related_projects.includes(p.slug))
  return (
    <>
      <ArticleTopbar hasToc={headings.length > 0} wide={wide} toggle={() => setWide((on) => !on)} />
      <div className="article-grid" data-article-grid="online" data-wide={wide && headings.length > 0}>
        <article className="article panel" data-preset={post.style_preset}>
          {restricted && (
            <aside className="studio-preview-banner">
              🔒 仅管理员可见 · 不会出现在公开列表、搜索与订阅中
              <a href="/studio/">返回写作台</a>
            </aside>
          )}
          <header className="article-heading">
            <div className="tags">
              {columnsOf(post).map((c) => (
                <a key={c} className="chip" href={categoryUrl(c)}>
                  {c}
                </a>
              ))}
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
              <time dateTime={published}>{siteDate(published)}</time>
              <span>{count} 字</span>
              <Clock3 size={16} />约 {Math.max(1, Math.ceil(count / 350))} 分钟
            </div>
          </header>
          {post.migrated_from && (
            <div className="migrated">
              <span>原载于 {post.migrated_from}</span>
              {post.original_url && (
                <a href={post.original_url} rel="noopener noreferrer">
                  查看原文 ↗
                </a>
              )}
            </div>
          )}
          <div className="article-body">
            <div className="reading-tools">
              <Contents
                items={headings}
                online
                article={restricted ? undefined : { slug: post.slug, title: post.title }}
              />
              {!restricted && post.series && <span data-series-position="" />}
            </div>
            {(post.summary || post.cover) && <ArticleIntro post={post} />}
            <MarkdownView text={post.content_md} preset={post.style_preset} headings={setHeadings} />
          </div>
          {!restricted && post.series && <SeriesLinks series={post.series} slug={post.slug} posts={posts} />}
          {related.length > 0 && (
            <section className="related-works">
              <h2>关联作品</h2>
              <div>
                {related.map((p) => (
                  <a className="project-link" key={p.slug} href={p.href}>
                    <img
                      src={p.cover}
                      alt=""
                      loading="lazy"
                      width={76}
                      height={57}
                      referrerPolicy={imageReferrerPolicy(p.cover)}
                    />
                    <div>
                      <small className="mono">{workCategory(p)}</small>
                      <strong>{workTitle(p)}</strong>
                    </div>
                    <ArrowUpRight size={17} />
                  </a>
                ))}
              </div>
            </section>
          )}
          {!restricted && <ArticleLicense href={readUrl(post.slug)} />}
          {!restricted && (
            <Conversation
              key={post.slug}
              slug={post.slug}
              initialLikes={visible?.likes}
              initialLiked={visible?.liked}
            />
          )}
        </article>
      </div>
    </>
  )
}
