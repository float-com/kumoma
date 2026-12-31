import { useEffect } from 'react'
import { Code2, Disc3, Gamepad2, TvMinimal, Star } from 'lucide-react'
import { site } from '../../config/site'
import { isPersonal } from '../../config/mode'
import type { SiteNow } from '../../lib/api'
import { useRemote } from '../../lib/remote'

export default function NowPlaying() {
  const { data, reload, error, loading } = useRemote<Partial<SiteNow>>('/api/site-now', undefined, 60000)
  useEffect(() => {
    try {
      if (typeof BroadcastChannel === 'undefined') return
      const channel = new BroadcastChannel('kumoma-site-now')
      channel.onmessage = () => void reload()
      return () => {
        channel.onmessage = null
        try {
          channel.close()
        } catch {
          // 受限窗口关闭频道失败也不影响跨页切换。
        }
      }
    } catch {
      // 仍由 useRemote 定期同步。
    }
  }, [reload])
  const now = error ? site.now : { ...site.now, ...data }
  if (isPersonal && !now.focus) return (
    <div className="now-list" role="status">
      <p>{error ? '暂时无法获取近况。' : loading ? '正在读取近况…' : '还没有更新近况，先听听今天的音乐吧。'}</p>
      {error && <button className="more" onClick={() => void reload()}>重试</button>}
      <div className="supply-track"><Disc3 />{site.now.bgm}</div>
    </div>
  )
  return (
    <div className="now-list">
      <div>
        <Code2 />
        <span className="now-value">{now.focus}</span>
        <b>{now.progress}%</b>
      </div>
      <div className="progress-track">
        <i style={{ width: now.progress + '%' }} />
      </div>
      <div>
        <Gamepad2 />
        <span className="now-value">{now.game}</span>
        <span className="game-meter" title={'进度 ' + now.gameProgress + '%'}>
          <i style={{ width: now.gameProgress + '%' }} />
        </span>
        <small>{now.gameProgress}%</small>
      </div>
      <div>
        <TvMinimal />
        <span className="now-value">{now.anime}</span>
        <span className="stars" role="img" aria-label={now.stars + ' 星'}>
          {Array.from({ length: now.stars }, (_, i) => (
            <Star key={i} size={14} fill="currentColor" />
          ))}
        </span>
      </div>
      <div className="supply-track">
        <Disc3 />
        {site.now.bgm}
        <span>
          <i /> BGM <b>播放中</b>
          <small>待机</small>
        </span>
      </div>
    </div>
  )
}
