import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import {
  Activity,
  ArrowUpRight,
  BookOpen,
  ChartNoAxesCombined,
  Feather,
  FileText,
  Gamepad2,
  Heart,
  MessageCircle,
  MessagesSquare,
  Pause,
  Play,
  RefreshCw,
} from 'lucide-react'
import { plain, type Popular, type Stats } from '../../lib/api'
import { useRemote } from '../../lib/remote'
import { siteDateTime } from '../../lib/siteDate'
import { chartPoints, comparison, volume } from './visitChart'

type Props = { token: string; active: boolean; openDiscussion: () => void }
const count = (value: number) => value.toLocaleString('zh-CN')

function Delta({ label, value, prior }: { label: string; value: number; prior: number }) {
  return (
    <span className="stat-delta" data-change={Math.sign(value - prior)}>
      {label} {comparison(value, prior)}
    </span>
  )
}
function Kpi({
  label,
  value,
  icon,
  unit,
  children,
}: {
  label: string
  value: number
  icon: ReactNode
  unit: string
  children: ReactNode
}) {
  return (
    <section className="kpi">
      <h3>
        {label}
        {icon}
      </h3>
      <div>
        <b key={value}>{count(value)}</b>
        <small>{unit}</small>
      </div>
      {children}
    </section>
  )
}
export function Overview({ data }: { data: Stats }) {
  const o = data.overview
  const total = o.published_posts + o.private_posts + o.draft_posts
  return (
    <div className="kpi-grid">
      <Kpi label="累计访问" icon={<Activity />} value={data.total_views} unit="次">
        <p>
          今日 +{count(o.today_views)}
          <Delta label="较昨日" value={o.today_views} prior={o.yesterday_views} />
        </p>
      </Kpi>
      <Kpi label="近 7 日热度" icon={<ChartNoAxesCombined />} value={o.week_views} unit="次">
        <p>
          日均 {Number((o.week_views / 7).toFixed(1))}
          <Delta label="较前 7 日" value={o.week_views} prior={o.prev_week_views} />
        </p>
      </Kpi>
      <Kpi
        label="内容资产"
        icon={<BookOpen />}
        value={total}
        unit={'篇文章 · ' + count(o.total_notes) + ' 条动态'}
      >
        <div className="post-fractions" aria-hidden="true">
          {[o.published_posts, o.private_posts, o.draft_posts].map((n, i) => (
            <i key={i} style={{ width: total ? (n * 100) / total + '%' : 0 }} />
          ))}
        </div>
        <p className="kpi-states">
          <span>已发布 {o.published_posts}</span>
          <span title="仅自己可见">私密 {o.private_posts}</span>
          <span>草稿 {o.draft_posts}</span>
        </p>
      </Kpi>
      <Kpi label="互动与图床" icon={<Heart />} value={o.total_likes} unit="次点赞">
        <p>
          <span>
            评论 {o.total_comments} · 纸笺 {o.total_guestbook}
          </span>
          <span>
            图床 {o.media_count} 份 / {volume(o.media_bytes)}
          </span>
        </p>
      </Kpi>
    </div>
  )
}

export function Trend({ data }: { data: Stats }) {
  const [period, setPeriod] = useState(7)
  const [hover, setHover] = useState<number>()
  const [focused, setFocused] = useState<number>()
  const [width, setWidth] = useState(640)
  const plot = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const node = plot.current
    if (!node) return
    const resize = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width) setWidth(Math.round(entry.contentRect.width))
    })
    resize.observe(node)
    return () => resize.disconnect()
  }, [])
  const { points, step, peak, line, peakIndex } = chartPoints(
    period === 7 ? data.daily : data.daily_30,
    width,
  )
  const index = hover ?? focused
  const cursor = index === undefined ? undefined : points[index]
  const tick = period === 7 ? (width < 340 ? 2 : 1) : width < 490 ? 7 : 5
  return (
    <section className="trend-plot panel">
      <header>
        <h3>
          <ChartNoAxesCombined size={18} />
          访问趋势
        </h3>
        <div className="chart-period" role="group" aria-label="趋势范围">
          {[7, 30].map((n) => (
            <button
              type="button"
              key={n}
              aria-pressed={period === n}
              onClick={() => {
                setPeriod(n)
                setHover(undefined)
                setFocused(undefined)
              }}
            >
              近 {n} 天
            </button>
          ))}
        </div>
      </header>
      <p className="dashboard-hint">
        峰值 <b>{count(peak)}</b> 次{peak ? ' · ' + points[peakIndex].day : ''}
      </p>
      <div ref={plot} className="trend-canvas">
        <svg
          viewBox={'0 0 ' + width + ' 201'}
          aria-label={'近 ' + period + ' 天访问量趋势图'}
          role="group"
          onPointerLeave={() => setHover(undefined)}
        >
          <defs>
            <linearGradient id="daily-amber" x2="0" y2="1">
              <stop stopColor="var(--accent-gold)" stopOpacity=".47" />
              <stop offset="1" stopColor="var(--accent-gold)" stopOpacity=".035" />
            </linearGradient>
          </defs>
          {[27, 75, 123, 171].map((y) => (
            <line
              key={y}
              x1="0"
              x2={width}
              y1={y}
              y2={y}
              stroke="var(--rule)"
              strokeDasharray={y === 171 ? undefined : '3 5'}
            />
          ))}
          <path d={line + ' V171 H18 Z'} fill="url(#daily-amber)" />
          <path d={line} stroke="var(--accent-amber)" strokeWidth="2.6" fill="none" />
          {cursor && (
            <line
              className="chart-guide"
              x1={cursor.x}
              x2={cursor.x}
              y1="5"
              y2="171"
              stroke="var(--tea)"
              strokeDasharray="4 4"
            />
          )}
          {points.map(({ x, y, views, day, label }, i) => {
            const last = i === points.length - 1
            const high = peak > 0 && i === peakIndex
            const selected = i === index
            return (
              <g
                key={day}
                className="chart-point"
                tabIndex={0}
                role="img"
                aria-label={label}
                onPointerEnter={() => {
                  if (focused === undefined) setHover(i)
                }}
                onPointerMove={(event) => {
                  if (event.movementX || event.movementY) setHover(i)
                }}
                onPointerDown={() => setHover(i)}
                onFocus={() => {
                  setFocused(i)
                  setHover(undefined)
                }}
                onBlur={() => setFocused(undefined)}
                onKeyDown={(event) => {
                  const target =
                    event.key === 'ArrowRight'
                      ? event.currentTarget.nextElementSibling
                      : event.key === 'ArrowLeft'
                        ? event.currentTarget.previousElementSibling
                        : null
                  if (target && target instanceof SVGElement && target.classList.contains('chart-point')) {
                    event.preventDefault()
                    target.focus()
                  }
                  if (event.key === 'Escape') {
                    setHover(undefined)
                    setFocused(undefined)
                  }
                }}
              >
                {(high || selected) && (
                  <circle cx={x} cy={y} r="11" fill="var(--accent-gold)" opacity=".35" />
                )}
                <circle
                  cx={x}
                  cy={y}
                  r={selected || high ? 5 : period === 7 ? 4 : 2.2}
                  fill={high || selected ? 'var(--tea)' : 'var(--bg-surface)'}
                  stroke="var(--tea)"
                  strokeWidth="1.6"
                />
                {((period === 7 && width > 420 && String(views).length * 9 < step) || high) && (
                  <text x={Math.max(24, Math.min(width - 24, x))} y={y - 14} textAnchor="middle">
                    {count(views)}
                  </text>
                )}
                {(last || (i % tick === 0 && (!i || x < width - 54))) && (
                  <text x={x} y="194" textAnchor="middle">
                    {last ? '今天' : day.slice(5).replace('-', '/')}
                  </text>
                )}
                <rect x={x - step / 2} y="0" width={step} height="201" fill="transparent" />
              </g>
            )
          })}
        </svg>
        {cursor && (
          <div
            className="chart-tip"
            role="tooltip"
            style={{
              left: 'clamp(7rem, ' + (cursor.x / width) * 100 + '%, 100% - 7rem)',
              top: cursor.y > 60 ? cursor.y - 49 : cursor.y + 17,
            }}
          >
            {cursor.label}
          </div>
        )}
      </div>
      <p className="dashboard-hint">按北京时间统计，10 分钟内同一访客访问同一页只计一次。</p>
    </section>
  )
}

function Ranking({ items, works = false }: { items: Popular[]; works?: boolean }) {
  const Icon = works ? Gamepad2 : FileText
  const high = Math.max(1, ...items.map((item) => item.views))
  return (
    <section className="panel ranking">
      <h3>
        <Icon size={18} />
        热门{works ? '作品' : '文章'}
        <small>TOP 05</small>
      </h3>
      {items.length ? (
        <ol>
          {items.map((entry, i) => {
            const summary = (
              <>
                <span>{String(i + 1).padStart(2, '0')}</span>
                <strong>{entry.title}</strong>
                {entry.archived && <small>已归档</small>}
                <b>{count(entry.views)}</b>
              </>
            )
            return (
              <li
                key={entry.path ?? 'archive-' + i}
                style={{ '--share': (entry.views / high) * 100 + '%' } as CSSProperties}
              >
                {entry.path && !entry.archived ? (
                  <a href={entry.path} target="_blank" rel="noopener" title={entry.title}>
                    {summary}
                  </a>
                ) : (
                  <div title={entry.title}>{summary}</div>
                )}
              </li>
            )
          })}
        </ol>
      ) : (
        <p className="blank-row">还没有访问记录</p>
      )}
    </section>
  )
}

function ActivityList({ items, open }: { items: Stats['recent_activity']; open: () => void }) {
  return (
    <section className="panel recent-activity">
      <header>
        <h3>
          <MessagesSquare size={18} />
          最新互动速览
        </h3>
        <button className="more" type="button" onClick={open}>
          审核
          <ArrowUpRight size={15} />
        </button>
      </header>
      {items.length ? (
        items.map((item) => {
          const Icon = item.kind === 'comment' ? MessageCircle : Feather
          return (
            <button
              type="button"
              key={item.kind + item.id}
              className="recent-row"
              onClick={open}
              title={plain(item.nickname) + ' · ' + item.target + ' · ' + plain(item.preview)}
            >
              <Icon size={15} />
              <strong>{plain(item.nickname)}</strong>
              <span>{plain(item.preview)}</span>
              <time dateTime={item.created_at}>{siteDateTime(item.created_at).slice(5, 16)}</time>
            </button>
          )
        })
      ) : (
        <p className="blank-row">还没有评论和纸笺</p>
      )}
    </section>
  )
}

export default function Visits({ token, active, openDiscussion }: Props) {
  const [auto, setAuto] = useState(true)
  const { data, error, reload, loading } = useRemote<Stats>(
    active ? '/api/studio/stats' : '',
    token,
    auto ? 15000 : 0,
  )
  return (
    <section className="dashboard-visits">
      <header className="stats-header">
        <h2>
          <Activity size={20} />
          站点观测台
        </h2>
        <span className="sync-state" data-live={auto && !error}>
          {error ? '同步失败' : auto ? '实时同步' : '已暂停'}
          {data && ' · 更新于 ' + siteDateTime(data.generated_at).slice(11)}
        </span>
        <div>
          <button
            type="button"
            aria-pressed={auto}
            onClick={() => {
              setAuto(!auto)
              if (!auto) void reload()
            }}
          >
            {auto ? <Pause size={14} /> : <Play size={14} />}自动刷新
          </button>
          <button type="button" onClick={() => void reload()} disabled={loading} aria-busy={loading}>
            <RefreshCw size={15} />
            刷新
          </button>
        </div>
      </header>
      {error && (
        <p role="alert">
          {error}
          {data && ' 当前保留上次成功同步的数据。'}
        </p>
      )}
      {data?.overview ? (
        <>
          <Overview data={data} />
          <div className="visits-grid">
            <Trend data={data} />
            <ActivityList items={data.recent_activity} open={openDiscussion} />
          </div>
          <div className="stats-rankings">
            <Ranking items={data.top_posts} />
            <Ranking items={data.top_works} works />
          </div>
        </>
      ) : data ? (
        <p role="status">看板需要新版 API，请更新服务后刷新。</p>
      ) : (
        !error && <p role="status">正在读取访问记录…</p>
      )}
    </section>
  )
}
