import { ArrowUpRight, Download, Gamepad2, Play } from 'lucide-react'
import { demoProps } from '../../config/projects'
import { assets } from '../../config/assets'
import { isPersonal } from '../../config/mode'
import RemoteNotice from '../layout/RemoteNotice'
import {
  homeWorks,
  mergeAssets,
  mergeWorks,
  workTitle,
  workCategory,
  type WorksData,
  type AssetsData,
  type ListedWork,
} from '../../lib/showcase'
import { imageReferrerPolicy } from '../../lib/mediaPolicy'
import { bilibiliPlayer, playableVideo } from '../../lib/video'
import { useRemote } from '../../lib/remote'
import PlayableConsoleModal from '../works/PlayableConsoleModal'
import CredentialsCopy from '../works/CredentialsCopy'

function Cartridge({ work: w, brand }: { work: ListedWork; brand: string }) {
  const title = workTitle(w)
  const hasVideo = playableVideo(w.video_url) || bilibiliPlayer(w.bilibili_bvid)
  return (
    <div className="cartridge" data-tilt="">
      <div className="grip">
        <span>{brand}</span>
        <i />
        <b />
      </div>
      <div className="cart-content">
        <a className="art" href={w.href}>
          <img
            referrerPolicy={imageReferrerPolicy(w.cover)}
            src={w.cover}
            alt={title + ' · 作品封面'}
            width="1152"
            height="512"
            decoding="async"
          />
          {w.version && (
            <span className="version cut">
              {w.playable ? 'DEMO v' : ''}
              {w.version}
            </span>
          )}
        </a>
        <div className="game-info" data-work={w.slug}>
          <span className="jp" aria-hidden="true" lang="ja">
            作品記録
          </span>
          <h2>
            <a href={w.href}>{title}</a>
          </h2>
          <div className="tags">
            {w.tags.slice(0, 5).map((tag) => (
              <span className="chip foil" key={tag}>
                {tag}
              </span>
            ))}
            <span className="engine">
              {w.playable && <Gamepad2 size={15} />}
              {w.engine || workCategory(w)}
            </span>
          </div>
          <p>{w.summary}</p>
          <div className="actions">
            {w.playable ? (
              <PlayableConsoleModal game={demoProps(w.playable)} />
            ) : (
              <a className="btn primary cut" href={w.url || w.href + (hasVideo ? '#video' : '')}
                rel={w.url ? 'noopener noreferrer' : undefined}>
                {hasVideo && !w.url ? <Play size={16} /> : <ArrowUpRight size={16} />}
                {w.url ? '访问在线 Demo' : hasVideo ? '观看演示' : '作品详情'}
              </a>
            )}
            {w.download && (
              <a
                className="btn outline"
                href={w.download}
                rel="noopener noreferrer"
                download={w.download.endsWith('.html') ? w.slug + '.html' : true}
              >
                <Download size={17} />
                下载
              </a>
            )}
            {(w.playable || w.url || hasVideo) && (
              <a className="more" href={w.href}>
                作品详情
                <ArrowUpRight size={16} />
              </a>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

// 两张作品卡共享同一请求。个人站首屏等待真实数据，示例站保留构建时的静态卡片。
export default function HomeShowcase({ brand }: { brand: string }) {
  const works = useRemote<WorksData>('/api/works')
  const vault = useRemote<AssetsData>('/api/assets')
  const all = mergeWorks(works.data)
  const { main, secondary: w } = homeWorks(works.data, all)
  const items = mergeAssets(vault.data, assets).slice(0, 4)
  return (
    <>
      <section className="panel game" data-has-playable={all.some((work) => !!work.playable?.play)}>
        <div className="section-head">
          <div className="code-label">
            <b>ACT.03</b>
            <span>//</span>
            {main?.playable ? 'GAME CARTRIDGE' : 'FEATURED WORK'}
          </div>
          <a className="more" href="/works/">
            全部作品
            <ArrowUpRight size={16} />
          </a>
        </div>
        {main ? (
          <Cartridge work={main} brand={brand} />
        ) : isPersonal ? (
          <RemoteNotice remote={works} label="精选作品">新作品正在整理中，欢迎稍后再来。</RemoteNotice>
        ) : <p>新作品正在整理中。</p>}
      </section>
      <section className="panel third">
        <div className="code-label">
          <b>SYS.02</b>
          <span>//</span>
          {w?.kind === 'fullstack' ? 'FULLSTACK' : 'PROJECT'}
        </div>
        {w ? (
          <>
            <a href={w.href} className="corner-link" aria-label={'查看作品 ' + w.name}>
              <ArrowUpRight size={19} />
            </a>
            <h2>
              <a href={w.href}>{w.name}</a>
              <small>
                {!isPersonal && w.kind === 'fullstack' && w.href === '/works/tea-ledger/' ? '前后端分离' : workCategory(w)}
              </small>
            </h2>
            <div className="stack-tags">
              {(w.frontend.length || w.tags.length) > 0 && (
                <span className="chip foil">
                  {(w.frontend.length ? w.frontend : w.tags).slice(0, 4).join(' + ')}
                </span>
              )}
              {!!w.backend.length && (
                <span className="chip sage foil">{w.backend.slice(0, 4).join(' + ')}</span>
              )}
            </div>
            {w.demo_credentials ? (
              <CredentialsCopy credentials={w.demo_credentials} />
            ) : (
              <p className="secondary-summary">{w.summary}</p>
            )}
          </>
        ) : isPersonal && !main ? (
          <RemoteNotice remote={works} label="推荐作品">还没有推荐作品。</RemoteNotice>
        ) : (
          <h2>
            <a href="/works/">更多作品筹备中 · 进入作品集</a>
          </h2>
        )}
      </section>
      <section className="panel third vault">
        <div className="code-label">
          <b>ACT.04</b>
          <span>//</span>ASSETS
        </div>
        <div className="section-head">
          <h2>素材画廊</h2>
          <a className="more" href="/assets/">
            进入素材库
            <ArrowUpRight size={16} />
          </a>
        </div>
        {isPersonal && !items.length ? (
          <RemoteNotice remote={vault} label="素材画廊">新素材正在整理中。</RemoteNotice>
        ) : (
          <div className="thumbs">
            {items.map((a) => (
              <a key={a.id} data-tilt="" href={'/assets/#' + encodeURIComponent(a.id)} title={a.name}>
                <img referrerPolicy={imageReferrerPolicy(a.image)} src={a.image} loading="lazy" alt={a.name} />
              </a>
            ))}
          </div>
        )}
      </section>
    </>
  )
}
