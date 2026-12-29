import { useState, useEffect } from 'react'
import { ArrowUpRight, CirclePlay, CodeXml, Download, Film } from 'lucide-react'
import { validSlug, type Listing } from '../../lib/articles'
import { workCategory, workTitle, workUrl, type WorkItem } from '../../lib/showcase'
import { useRemote } from '../../lib/remote'
import { recordView } from '../../lib/metrics'
import { imageReferrerPolicy } from '../../lib/mediaPolicy'
import { bilibiliPlayer, playableVideo } from '../../lib/video'
import { site } from '../../config/site'
import CredentialsCopy from './CredentialsCopy'
import JournalList from '../blog/JournalList'

function Videos({ work }: { work: WorkItem }) {
  const [playing, start] = useState(false)
  const [failed, setFailed] = useState(false)
  const direct = playableVideo(work.video_url),
    player = bilibiliPlayer(work.bilibili_bvid)
  if (!direct && !player) return null
  return (
    <section className="demo-video" id="video">
      <h2>
        <Film size={22} />
        演示视频
      </h2>
      <div className="video-stage">
        {direct && failed && (
          <a className="btn outline" href={direct} target="_blank" rel="noopener noreferrer">
            视频暂时无法播放，打开原视频 <ArrowUpRight size={16} />
          </a>
        )}
        {direct && !failed && (
          <video
            onError={() => setFailed(true)}
            controls
            playsInline
            preload="metadata"
            src={direct}
            aria-label={work.name + ' · 演示视频'}
          />
        )}
        {player &&
          (playing ? (
            <iframe
              src={player}
              title={work.name + ' · B 站演示'}
              allow="fullscreen; picture-in-picture"
              allowFullScreen
              sandbox="allow-scripts allow-same-origin allow-presentation"
              referrerPolicy="no-referrer"
            />
          ) : (
            <button className="video-launch" onClick={() => start(true)}>
              <img referrerPolicy={imageReferrerPolicy(work.cover)} src={work.cover} alt="" loading="lazy" />
              <span>
                <CirclePlay size={44} />
                点击加载 B 站播放器
              </span>
            </button>
          ))}
      </div>
    </section>
  )
}

export default function OnlineWorkView({ posts }: { posts: Listing[] }) {
  const [slug, setSlug] = useState<string>()
  useEffect(() => setSlug(new URLSearchParams(location.search).get('slug') || ''), [])
  const valid = slug && slug !== 'view' && validSlug(slug)
  const { data, loading, status, reload } = useRemote<WorkItem>(
    valid ? '/api/works/' + encodeURIComponent(slug) : '',
  )
  const item = data && data.slug === slug ? data : undefined
  useEffect(() => {
    if (!item) return
    const title = workTitle(item)
    document.title = title + ' · ' + site.name + ' · ' + site.brand
    recordView(workUrl(item.slug), 'work', title)
    if (location.hash === '#video') document.getElementById('video')?.scrollIntoView()
  }, [item])
  if (!item)
    return (
      <section className="panel reader-state">
        <h1>
          {slug === undefined || loading
            ? '正在翻开作品…'
            : !valid || status === 404
              ? '没有找到这件作品'
              : '暂时无法读取作品'}
        </h1>
        {valid && !loading && status !== 404 && (
          <button className="btn outline" onClick={reload}>
            重试
          </button>
        )}
      </section>
    )
  return (
    <article className="detail live-work">
      <header className="panel detail-head">
        <div>
          <div className="code-label">
            <b>WORK</b>
            <span>//</span>
            {workCategory(item)}
          </div>
          <h1>{workTitle(item)}</h1>
          <div className="stack-tags">
            {[...new Set([...item.tags, ...item.frontend, item.engine, item.version].filter(Boolean))].map(
              (t) => (
                <span key={t} className="chip foil">
                  {t}
                </span>
              ),
            )}
            {item.backend.map((t) => (
              <span key={t} className="chip sage foil">
                {t}
              </span>
            ))}
          </div>
          {item.kind !== 'game' && item.subtitle && <h3>{item.subtitle}</h3>}
          <p>{item.summary}</p>
          {item.demo_credentials && <CredentialsCopy credentials={item.demo_credentials} />}
          <div className="actions">
            {item.url && (
              <a className="btn primary cut" href={item.url} rel="noopener noreferrer">
                访问项目
                <ArrowUpRight size={16} />
              </a>
            )}
            {item.source_url && (
              <a className="btn outline" href={item.source_url} rel="noopener noreferrer">
                <CodeXml size={16} />
                源码
              </a>
            )}
            {item.download && (
              <a className="btn outline" href={item.download} download rel="noopener noreferrer">
                <Download size={16} />
                下载
              </a>
            )}
          </div>
        </div>
        <img
          className="cover"
          referrerPolicy={imageReferrerPolicy(item.cover)}
          src={item.cover}
          alt={workTitle(item)}
        />
      </header>
      {(item.highlights.length > 0 ||
        item.screenshots.length > 0 ||
        playableVideo(item.video_url) ||
        bilibiliPlayer(item.bilibili_bvid) ||
        item.review) && (
        <div className="panel detail-body">
          {!!item.highlights.length && (
            <>
              <h2>技术亮点</h2>
              <dl>
                {item.highlights.map(([k, v], i) => (
                  <div key={i}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
            </>
          )}
          <Videos key={item.slug} work={item} />
          {!!item.screenshots.length && (
            <>
              <h2>画面预览</h2>
              <div className="screens" data-zoom="">
                {item.screenshots.map((s, i) => (
                  <figure key={i}>
                    <button className="zoom-button" aria-label={'放大图片 ' + (s.alt || i + 1)}>
                      <img
                        referrerPolicy={imageReferrerPolicy(s.src)}
                        src={s.src}
                        alt={s.alt}
                        loading="lazy"
                      />
                    </button>
                    {s.alt && <figcaption>{s.alt}</figcaption>}
                  </figure>
                ))}
              </div>
            </>
          )}
          {item.review && (
            <>
              <h2>开发复盘</h2>
              <p>{item.review}</p>
            </>
          )}
        </div>
      )}
      <JournalList posts={posts} project={item.slug} />
    </article>
  )
}
