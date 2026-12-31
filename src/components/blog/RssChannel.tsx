import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, BookOpen, Check, Copy, FileCode2, Rss } from 'lucide-react'
import { useRemote } from '../../lib/remote'
import type { PostSummary } from '../../lib/api'
import { mergePosts, type Listing } from '../../lib/articles'
import { copyText } from '../../lib/feedback'
import PostList from './PostList'
import { isPersonal } from '../../config/mode'
import RemoteNotice from '../layout/RemoteNotice'

const readers = [
  ['Follow', '选择添加订阅，粘贴地址，确认关注云隙。'],
  ['Feedly', '打开 Follow Sources，粘贴地址并选择收藏夹。'],
  ['NetNewsWire', '选择 Add Web Feed，粘贴地址后添加。'],
]

export default function RssChannel({ posts }: { posts: Listing[] }) {
  const remote = useRemote<PostSummary[]>('/api/posts')
  const { data, error } = remote
  const articles = mergePosts(posts, data)
  const [origin, setOrigin] = useState('')
  const [copied, setCopied] = useState(false)
  const field = useRef<HTMLElement>(null)
  useEffect(() => setOrigin(location.origin), [])
  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(false), 2600)
    return () => window.clearTimeout(timer)
  }, [copied])
  // 生产代理在同一个入口处理动态订阅和静态回退。探测结果只影响状态和预览。
  const path = '/rss.xml'
  const url = origin + path

  return (
    <div className="rss-grid">
      <section className="panel feed-channel">
        <div className="channel-graphic" aria-hidden="true">
          <i />
          <i />
          <i />
          <Rss size={54} strokeWidth={1.45} />
        </div>
        <div className="code-label">
          <b>RSS 2.0</b>
          <span>//</span> KUMOMA
        </div>
        <h2>什么是 RSS？</h2>
        <p>把下面的地址添加到阅读器，云隙的新文章就会按时间送达。无需注册，想读时再打开。</p>
        <div className="feed-copy">
          <code ref={field}>{url}</code>
          <button
            className="btn primary cut"
            type="button"
            disabled={!origin}
            onClick={async () => setCopied(await copyText(url, '订阅地址', field.current!))}
          >
            {copied ? <Check size={16} /> : <Copy size={16} />}
            {copied ? '已复制' : '复制订阅地址'}
          </button>
        </div>
        <div className="feed-foot">
          <span className={'status cut' + (data && !error ? ' online' : '')} role="status">
            <i />
            {error ? (isPersonal ? '暂时离线' : '静态归档') : data ? '动态更新' : '读取中'}
          </span>
          <a href={path} target="_blank" rel="noopener" className="more">
            <FileCode2 size={15} />
            查看原始 XML 源<ArrowUpRight size={14} />
          </a>
        </div>
      </section>
      <section className="panel feed-guide">
        <h2>
          <BookOpen size={21} />
          在阅读器里订阅
        </h2>
        <ol>
          {readers.map(([name, hint], i) => (
            <li key={name}>
              <span aria-hidden="true">0{i + 1}</span>
              <div>
                <strong>{name}</strong>
                <p>{hint}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>
      <section className="panel feed-preview">
        <div className="section-head">
          <h2>最新手记</h2>
          <span className="mono">{articles.length} 篇 · 按发布时间排列</span>
        </div>
        {!isPersonal && error && <p className="sync-info">暂时无法连接在线文库，当前展示静态归档。</p>}
        {articles.length ? (
          <PostList posts={articles} />
        ) : isPersonal ? (
          <RemoteNotice remote={remote} label="在线文库">第一篇手记还在路上。</RemoteNotice>
        ) : (
          <p className="sync-info">第一篇手记还在路上。</p>
        )}
      </section>
    </div>
  )
}
