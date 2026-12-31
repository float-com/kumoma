import { siteDateTime, siteInstant } from '../../lib/siteDate.ts'
import { imageReferrerPolicy } from '../../lib/mediaPolicy'
import { useState } from 'react'
import { ArrowUpRight, Coffee, Leaf, Radio, Sun } from 'lucide-react'
import { notes, type Note } from '../../config/notes'
import { isPersonal } from '../../config/mode'
import RemoteNotice from '../layout/RemoteNotice'
import type { OnlineNote } from '../../lib/api'
import { useRemote } from '../../lib/remote'

const moodIcons = [Sun, Leaf, Radio, Coffee]
function useNotes(poll = 0) {
  const { data, error, reload, loading } = useRemote<OnlineNote[]>('/api/notes', undefined, poll)
  const remote: Note[] = (data || []).map((n) => ({
    ...n,
    id: 'note-' + n.id,
    date: n.created_at,
    image: n.image ?? undefined,
    link: n.link ?? undefined,
  }))
  const items = isPersonal ? remote : [...remote, ...notes]
  return {
    items: items.sort((a, b) => siteInstant(b.date).getTime() - siteInstant(a.date).getTime()),
    loading,
    error,
    reload,
  }
}

export function LatestNote() {
  const feed = useNotes()
  const [latest] = feed.items
  if (isPersonal && !latest)
    return <RemoteNotice compact remote={feed} label="碎碎念">新的碎碎念还在酝酿。</RemoteNotice>
  if (!latest) return null
  const date = siteDateTime(latest.date)
  return (
    <a className="latest-note" href="/notes/">
      <Radio size={16} />
      <strong>最新碎碎念</strong>
      <time dateTime={latest.date}>{date.slice(5, 10).replace('-', '.')}</time>
      <span>{latest.content}</span>
      <ArrowUpRight size={15} />
    </a>
  )
}

export default function NoteFeed() {
  const feed = useNotes(45000)
  const { items, error, reload } = feed
  const [filter, setFilter] = useState('')
  if (isPersonal && !items.length)
    return <RemoteNotice remote={feed} label="碎碎念">下一条随记还在酝酿。</RemoteNotice>
  const tags = ['', ...new Set(items.map((n) => n.tag).filter(Boolean))]
  const active = tags.includes(filter) ? filter : ''
  const visible = items.filter((n) => !active || n.tag === active)
  return (
    <>
      <div className="section-head feed-bar">
        <div className="filters" role="group" aria-label="动态标签">
          {tags.map((tag) => (
            <button
              type="button"
              className="cut"
              key={tag}
              aria-pressed={active === tag}
              data-tag={tag}
              onClick={() => setFilter(tag)}
            >
              {tag === '全部' ? '标签「全部」' : tag || '全部'}
            </button>
          ))}
        </div>
        <span className="mono" aria-live="polite">
          <b className="note-count">{visible.length}</b> 条动态
        </span>
      </div>
      {error && (
        <p className="sync-info">
          暂时无法同步，先看看已收录的随记。{' '}
          <button type="button" onClick={reload}>
            重新连接
          </button>
        </p>
      )}
      <ol className="note-feed">
        {visible.map((n, i) => {
          const Mood = moodIcons[i % moodIcons.length]
          const date = siteDateTime(n.date)
          const [year, month, day] = date.slice(0, 10).split('-')
          const alt = n.tag + ' · ' + month + ' 月 ' + day + ' 日随记配图'
          return (
            <li className="feed-entry" data-category={n.tag} id={n.id} key={n.id}>
              <time dateTime={n.date}>
                <b>
                  {month}.{day}
                </b>
                <span>
                  {year}　{date.slice(11, 16)}
                </span>
              </time>
              <article className="panel note-card">
                <div>
                  <header>
                    <span className="chip foil">{n.tag}</span>
                    <span className="note-mood">
                      <Mood size={15} />
                      {n.mood}
                    </span>
                  </header>
                  <p>{n.content}</p>
                  {n.link && (
                    <a className="more" href={n.link} rel="noopener noreferrer">
                      {n.link.startsWith('/blog/')
                        ? '读开发手记'
                        : n.link.startsWith('/works/')
                          ? '查看作品'
                          : n.link.startsWith('/assets/')
                            ? '查看素材'
                            : '相关链接'}
                      <ArrowUpRight size={15} />
                    </a>
                  )}
                </div>
                {n.image && (
                  <figure data-zoom>
                    <button type="button" className="zoom-button" aria-label={'放大图片 ' + alt}>
                      <img
                        src={n.image}
                        referrerPolicy={imageReferrerPolicy(n.image)}
                        alt={alt}
                        width={320}
                        height={190}
                        loading={i === 0 ? 'eager' : 'lazy'}
                      />
                    </button>
                  </figure>
                )}
              </article>
            </li>
          )
        })}
      </ol>
      {!items.length && <p className="empty">下一条随记还在酝酿。</p>}
    </>
  )
}
