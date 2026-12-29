import { useState, type SubmitEvent } from 'react'
import {
  Activity,
  Archive,
  ArrowUpRight,
  Download,
  FileText,
  Gamepad2,
  RefreshCw,
  Save,
  Star,
} from 'lucide-react'
import { site } from '../../config/site'
import { api, ApiError, errorText, type Popular, type SiteNow, type Stats } from '../../lib/api'
import { useRemote } from '../../lib/remote'
import { notify } from '../../lib/feedback'
import { useFormRevision } from './useFormRevision'

type Props = { token: string; setDirty: (dirty: boolean) => void }

function Trend({ daily }: Pick<Stats, 'daily'>) {
  const peak = Math.max(...daily.map((d) => d.views), 1)
  const points = daily.map(({ views }, index) => ({
    x: 46 + index * 94,
    y: 169 - (views / peak) * 135,
  }))
  const line = points.map((p) => p.x + ',' + p.y).join(' ')
  return (
    <figure className="trend-plot">
      <svg viewBox="0 0 656 198" role="img" aria-label="近七日访问量趋势图">
        <title>{daily.map((d) => d.day + '，' + d.views + ' 次').join('。')}</title>
        <defs>
          <linearGradient id="daily-amber" x2="0" y2="1">
            <stop stopColor="var(--accent-gold)" stopOpacity="0.48" />
            <stop offset="1" stopColor="var(--accent-gold)" stopOpacity="0.03" />
          </linearGradient>
        </defs>
        {[34, 79, 124, 169].map((y) => (
          <line
            key={y}
            x1="0"
            x2="656"
            y1={y}
            y2={y}
            stroke="var(--border-line)"
            strokeDasharray={y === 169 ? '0' : '4 6'}
          />
        ))}
        <polygon points={'46,169 ' + line + ' 610,169'} fill="url(#daily-amber)" />
        <polyline
          points={line}
          fill="none"
          stroke="var(--accent-amber)"
          strokeWidth="3"
          strokeLinejoin="round"
        />
        {points.map(({ x, y }, i) => (
          <g key={daily[i].day}>
            <line
              x1={x}
              x2={x}
              y1={y}
              y2="169"
              stroke="var(--accent-amber)"
              strokeOpacity=".28"
              strokeDasharray="3 5"
            />
            {i === points.length - 1 && (
              <circle cx={x} cy={y} r="13" fill="var(--accent-gold)" opacity=".26" />
            )}
            <circle cx={x} cy={y} r="5" fill="var(--bg-surface)" stroke="var(--tea)" strokeWidth="3" />
            <text x={x} y={y - 15} textAnchor="middle" fill="var(--text-primary)">
              {daily[i].views}
            </text>
          </g>
        ))}
      </svg>
      <figcaption>
        {daily.map(({ day, views }, i) => (
          <time key={day} dateTime={day} title={day + ' · ' + views + ' 次'}>
            {i === daily.length - 1 ? '今天' : day.slice(5).replace('-', '/')}
            <span className="sr-only">{views} 次访问</span>
          </time>
        ))}
      </figcaption>
    </figure>
  )
}

function Ranking({ items, works = false }: { items: Popular[]; works?: boolean }) {
  const Icon = works ? Gamepad2 : FileText
  return (
    <div className="ranking">
      <h3>
        <Icon size={17} />
        热门{works ? '作品' : '文章'}
        <small>TOP 05</small>
      </h3>
      {items.length ? (
        <ol>
          {items.map((entry, i) => {
            const summary = (
              <>
                <span>0{i + 1}</span>
                <strong>{entry.title}</strong>
                <b>{entry.views}</b>
              </>
            )
            return (
              <li key={entry.path ?? `archive-${i}`}>
                {entry.path && !entry.archived ? (
                  <a href={entry.path} target="_blank" rel="noopener" title={entry.title}>
                    {summary}
                  </a>
                ) : (
                  <div className="flex min-h-[50px] items-center gap-3 py-2" title={entry.title}>
                    {summary}
                    <small className="shrink-0">已归档</small>
                  </div>
                )}
              </li>
            )
          })}
        </ol>
      ) : (
        <p className="blank-row">还没有访问记录</p>
      )}
    </div>
  )
}

function Visits({ token }: Pick<Props, 'token'>) {
  const { data, error, reload } = useRemote<Stats>('/api/studio/stats', token)
  return (
    <section className="panel dashboard-visits">
      <div className="section-head">
        <h2>
          <Activity size={20} />
          访问概览
        </h2>
        <button type="button" className="more" onClick={() => void reload()}>
          <RefreshCw size={15} />
          刷新
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {data ? (
        <div className="visits-grid">
          <div className="visits-chart">
            <div className="pv-summary">
              <div>
                累计访问 <b>{data.total_views.toLocaleString('zh-CN')}</b>
              </div>
              <div>
                近 7 天 <b>{data.daily.reduce((sum, d) => sum + d.views, 0).toLocaleString('zh-CN')}</b>
              </div>
              <div>
                今日 <b>{data.daily.at(-1)?.views.toLocaleString('zh-CN')}</b>
              </div>
            </div>
            <Trend daily={data.daily} />
            <p className="dashboard-hint">按北京时间统计。同一访客在 10 分钟内重复打开同一页只计一次。</p>
          </div>
          <Ranking items={data.top_posts} />
          <Ranking items={data.top_works} works />
        </div>
      ) : (
        !error && <p role="status">正在读取访问记录…</p>
      )}
    </section>
  )
}

function NowEditor({ token, setDirty }: Props) {
  const { data, error, reload, setData } = useRemote<Partial<SiteNow>>('/api/site-now')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const [conflict, setConflict] = useState(false)
  const now = { ...site.now, ...data }
  const { changed, checkpoint } = useFormRevision(token, setDirty)

  async function readLatest() {
    if (busy) return
    const current = checkpoint()
    setBusy(true)
    try {
      const latest = await api<Partial<SiteNow>>('/api/site-now')
      if (!current()) return
      setData(latest)
      setDirty(false)
      setFailure('')
      setConflict(false)
    } catch (e) {
      if (current()) setFailure(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  async function save(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || !data || conflict) return
    const current = checkpoint()
    const form = new FormData(event.currentTarget)
    const body = {
      expected_updated_at: data.updated_at ?? null,
      focus: String(form.get('focus')).trim(),
      progress: Number(form.get('progress')),
      game: String(form.get('game')).trim(),
      gameProgress: Number(form.get('gameProgress')),
      anime: String(form.get('anime')).trim(),
      stars: Number(form.get('stars')),
    }
    setBusy(true)
    setFailure('')
    try {
      const saved = await api<SiteNow>('/api/studio/site-now', { method: 'PUT', body, token })
      if (!current()) return
      setData(saved)
      setDirty(false)
      notify('补给站已更新', 'note', '首页已同步最新近况。')
      if (typeof BroadcastChannel !== 'undefined') {
        const channel = new BroadcastChannel('kumoma-site-now')
        channel.postMessage('refresh')
        channel.close()
      }
    } catch (e) {
      if (current()) {
        setFailure(errorText(e))
        setConflict(e instanceof ApiError && e.status === 409)
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="panel dashboard-now">
      <div className="section-head">
        <h2>
          <Star size={20} />
          当前补给站
        </h2>
        <a className="more" href="/" target="_blank" rel="noopener">
          查看首页
          <ArrowUpRight size={15} />
        </a>
      </div>
      {error && (
        <p role="alert">
          {error}{' '}
          <button type="button" onClick={() => void reload()}>
            重试
          </button>
        </p>
      )}
      {data ? (
        <form key={data.updated_at} onSubmit={save} onChange={changed}>
          <fieldset disabled={busy}>
            <label>
              当前在做
              <input name="focus" required maxLength={64} defaultValue={now.focus} />
            </label>
            <label>
              进度（%）
              <input name="progress" type="number" min="0" max="100" required defaultValue={now.progress} />
            </label>
            <label>
              在玩游戏
              <input name="game" required maxLength={64} defaultValue={now.game} />
            </label>
            <label>
              进度（%）
              <input
                name="gameProgress"
                type="number"
                min="0"
                max="100"
                required
                defaultValue={now.gameProgress}
              />
            </label>
            <label>
              在追动画
              <input name="anime" required maxLength={64} defaultValue={now.anime} />
            </label>
            <label>
              评分（星）
              <input name="stars" type="number" min="1" max="5" required defaultValue={now.stars} />
            </label>
          </fieldset>
          {failure && <p role="alert">{failure}</p>}
          {conflict && (
            <p className="dashboard-hint">
              读取后将替换本页尚未保存的近况。{' '}
              <button className="more" type="button" disabled={busy} onClick={() => void readLatest()}>
                读取最新版
              </button>
            </p>
          )}
          <div className="section-head">
            <small className="dashboard-hint">{data.focus ? '已使用在线近况' : '当前使用站点默认值'}</small>
            <button className="btn primary cut" type="submit" disabled={busy || conflict}>
              <Save size={16} />
              {busy ? '保存中…' : '保存近况'}
            </button>
          </div>
        </form>
      ) : (
        !error && <p role="status">正在读取近况…</p>
      )}
    </section>
  )
}

function Backup({ token }: Pick<Props, 'token'>) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function download() {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const { blob, filename } = await api<{ blob: Blob; filename: string }>('/api/studio/backup.zip', {
        token,
        zip: true,
        timeout: 180000,
      })
      const link = document.createElement('a')
      const url = URL.createObjectURL(blob)
      link.href = url
      link.download = filename
      document.body.append(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 30000)
      notify('备份包已生成', 'note', filename)
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="panel dashboard-backup">
      <h2>
        <Archive size={20} />
        数据备份
      </h2>
      <div className="backup-sheet">
        <div className="code-label">
          <b>ZIP</b>
          <span>//</span> KUMOMA BACKUP
        </div>
        <dl>
          <div>
            <dt>kumoma.db</dt>
            <dd>数据库快照</dd>
          </div>
          <div>
            <dt>posts/*.md</dt>
            <dd>在线文章、私密稿及草稿</dd>
          </div>
          <div>
            <dt>site/*.json</dt>
            <dd>已保存的站点配置</dd>
          </div>
        </dl>
      </div>
      <p className="dashboard-hint">备份含私密稿、草稿和留言数据，请妥善保管。静态源码与图床原文件需单独备份。</p>
      {error && <p role="alert">{error}</p>}
      <button type="button" className="btn primary cut" disabled={busy} onClick={download}>
        <Download size={17} />
        {busy ? '正在打包…' : '一键下载全站备份 (.zip)'}
      </button>
    </section>
  )
}

export default function Dashboard(props: Props) {
  return (
    <div className="dashboard">
      <Visits token={props.token} />
      <NowEditor {...props} />
      <Backup token={props.token} />
    </div>
  )
}
