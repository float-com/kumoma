import { siteDate } from '../../lib/siteDate.ts'
import { useEffect, useLayoutEffect, useRef, useState, type SubmitEvent } from 'react'
import { Bell, Globe, Leaf, LockKeyhole, Send, X } from 'lucide-react'
import { moods, paperKey, parsePapers, type Paper } from '../../lib/papers'
import { api, ApiError, submissionError, plain, type GuestPaper } from '../../lib/api'
import { useRemote } from '../../lib/remote'
import WebsiteField from '../layout/WebsiteField'
import { notify } from '../../lib/feedback'
import { useWithdrawal, type Created } from '../../lib/withdrawal'
import { isPersonal } from '../../config/mode'

const colors = { amber: '琥珀', sage: '青瓷', cream: '米纸' }
type WallPaper = Paper & { style?: GuestPaper['paper_style']; pinned?: boolean; public?: boolean }
function display(p: GuestPaper): WallPaper {
  return {
    id: 'public-' + p.id,
    name: plain(p.nickname),
    mood: plain(p.mood),
    message: plain(p.content),
    date: siteDate(p.created_at),
    style: p.paper_style,
    pinned: p.is_pinned,
    public: true,
  }
}
function PaperCard({ paper, remove, busy }: { paper: WallPaper; remove?: () => void; busy?: boolean }) {
  return (
    <li className="pinned-note" data-paper={paper.style} data-id={paper.id}>
      <article className="paper cut">
        <header>
          <span className="note-mood">
            <Leaf size={14} />
            {paper.mood}
          </span>
          {paper.public && (!remove || paper.pinned) && <small>{paper.pinned ? '置顶' : '公开'}</small>}
          {remove && (
            <button
              type="button"
              disabled={busy}
              className={paper.public ? 'withdraw-paper' : 'icon-button'}
              aria-label={`删除${paper.name}的${paper.public ? '公开' : '本地'}纸笺`}
              title={paper.public ? '取下公开纸笺' : '删除本地纸笺'}
              onClick={remove}
            >
              {paper.public ? '删除' : <X size={16} />}
            </button>
          )}
        </header>
        <p>{paper.message}</p>
        <footer>
          <strong>
            {paper.name}
            {!paper.public && <small> · 仅本机可见</small>}
          </strong>
          <time dateTime={paper.date}>{paper.date.slice(5).replace('-', ' / ')}</time>
        </footer>
      </article>
    </li>
  )
}

export default function PaperWall({ embedded = false }: { embedded?: boolean }) {
  const [style, setStyle] = useState<GuestPaper['paper_style']>('amber')
  const [sending, setSending] = useState(false)
  const submitting = useRef(false)
  const mounted = useRef(false)
  useLayoutEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const [mode, setMode] = useState<'public' | 'preview' | 'offline'>('public')
  const {
    data,
    error: offline,
    reload,
    setData,
  } = useRemote<GuestPaper[]>('/api/guestbook', undefined, 30000)
  const withdrawal = useWithdrawal('/api/guestbook', setData, reload)
  // 重新连上只恢复读取。用户选的预览和断网后的草稿，都要显式切回才能公开。
  const local = !!offline || mode !== 'public'
  useEffect(() => {
    if (offline) setMode((current) => (current === 'public' ? 'offline' : current))
  }, [offline])
  const visible = data ?? []
  const [mine, setMine] = useState<Paper[]>([])
  const [mood, setMood] = useState<string>(moods[0])
  const [length, setLength] = useState(0)
  const [error, setError] = useState('')
  const [ready, setReady] = useState(false)
  const [localUnreadable, setLocalUnreadable] = useState(false)
  const loading = !ready || (!data && !offline)
  const empty = !loading && !offline && !localUnreadable && !visible.length && !mine.length
  const reserve = embedded && loading && !mine.length
  const wall = useRef<HTMLUListElement>(null)
  // 只在关于页首次加载时记住更新前的滚动位置。首轮请求结束（含失败）后不再跟随。
  const pinned = useRef<boolean | null>(false)
  useLayoutEffect(() => {
    if (!embedded || pinned.current === null) return
    const page = document.scrollingElement
    if (!page) return
    if (loading) {
      const track = () => {
        pinned.current = page.scrollHeight - page.clientHeight - page.scrollTop <= 8
      }
      track()
      window.addEventListener('scroll', track, { passive: true })
      return () => window.removeEventListener('scroll', track)
    }

    const wasPinned = pinned.current
    pinned.current = null
    if (!wasPinned || offline || !data || mine.length || localUnreadable) return
    if (document.activeElement?.closest('.embedded-desk') || window.getSelection()?.toString()) return
    const top = page.scrollHeight - page.clientHeight
    if (top > page.scrollTop) window.scrollTo({ top, behavior: 'instant' })
  }, [embedded, loading, data, offline, mine.length, localUnreadable])

  useEffect(() => {
    function read() {
      try {
        setMine(parsePapers(localStorage.getItem(paperKey)))
        setLocalUnreadable(false)
        setError('')
      } catch {
        setLocalUnreadable(true)
      }
    }
    read()
    setReady(true)
    function sync(event: StorageEvent) {
      if (event.key === paperKey || !event.key) read()
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])

  function save(change: (papers: Paper[]) => Paper[]) {
    try {
      const updated = change(parsePapers(localStorage.getItem(paperKey)))
      localStorage.setItem(paperKey, JSON.stringify(updated))
      setMine(updated)
      setLocalUnreadable(false)
      setError('')
      return true
    } catch {
      setError('这次修改未能保存。请检查浏览器的存储权限和剩余空间。')
      notify('本机存储不可用', 'warning')
      return false
    }
  }
  function switchMode() {
    if (
      local &&
      length &&
      !window.confirm('切回公开留言后，当前草稿会保留。再次点击「公开投递纸笺」才会公开，确认切换吗？')
    )
      return
    setMode(local ? 'public' : 'preview')
    setError('')
  }
  async function post(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting.current || loading) return
    const form = event.currentTarget
    const data = new FormData(form)
    const name = String(data.get('name') || '').trim()
    const message = String(data.get('message') || '').trim()
    if (!name || !message || name.length > 16 || message.length > 96) {
      setError('请填写昵称和一句话，不能只写空格。')
      return
    }
    const date = siteDate(Date.now())
    let newId = Date.now().toString(36)
    if (local) {
      const paper = { id: newId, name, mood, message, date, style }
      if (!save((existing) => [paper, ...existing])) return
      notify('纸笺已保存在本机', 'note', '只有当前浏览器可见。')
    } else {
      submitting.current = true
      setSending(true)
      setError('')
      try {
        const { delete_token, ...fresh } = await api<Created<GuestPaper>>('/api/guestbook', {
          method: 'POST',
          body: {
            nickname: name,
            content: message,
            mood,
            paper_style: style,
            website: data.get('website') || '',
          },
        })
        // 跨页后仍保存仅返回一次的撤回凭证，但不再更新旧页面或触发通知。
        if (delete_token) withdrawal.remember(fresh, delete_token, mounted.current)
        if (!mounted.current) return
        newId = 'public-' + fresh.id
        setData((current) => [
          ...(current || []).filter((p) => p.is_pinned),
          fresh,
          ...(current || []).filter((p) => !p.is_pinned && p.id !== fresh.id),
        ])
        void reload()
        notify('纸笺已挂上风铃', 'note', '留言墙上的访客都能看到了。')
      } catch (error) {
        if (!mounted.current) return
        if (!(error instanceof ApiError) || error.status >= 500) {
          setMode('offline')
          void reload()
        }
        setError(submissionError(error))
        return
      } finally {
        if (mounted.current) {
          submitting.current = false
          setSending(false)
        }
      }
    }
    form.reset()
    setMood(moods[0])
    setLength(0)
    requestAnimationFrame(() => {
      if (!mounted.current) return
      wall.current?.focus({ preventScroll: true })
      wall.current?.querySelector(`[data-id="${newId}"]`)?.scrollIntoView({
        block: 'center',
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
      })
    })
  }
  return (
    <div className={embedded ? 'paper-embedded' : undefined}>
      <div className="section-head wall-head">
        <h2 id="wall-title">
          <Bell size={20} />
          {embedded ? '暖茶留言笺' : '风铃纸笺'}
        </h2>
        <span className="wall-status" role="status">
          {loading ? (
            '纸笺加载中…'
          ) : offline ? (
            <>
              公开纸笺读取失败
              <button type="button" onClick={reload}>
                重新连接
              </button>
            </>
          ) : visible.length > 0 ? (
            `公开 ${visible.length}`
          ) : null}
          {mine.length > 0 && <span>仅本机可见 {mine.length}</span>}
          {localUnreadable && <span>无法读取本机纸笺，请检查存储权限或本地数据。</span>}
        </span>
      </div>
      {(empty || reserve) && (
        <div className={`pinned-note paper-invite${reserve ? ' paper-loading' : ''}`} aria-hidden={reserve}>
          <article className="paper cut">
            <strong className="note-mood">
              <Leaf size={16} />
              {reserve ? '等风捎来纸笺…' : isPersonal ? '等你挂上第一张纸笺' : '示例 · Kumo 的邀请'}
            </strong>
            <p>茶还温着，风铃也在等你。今天有什么小事，想和路过的人分享吗？</p>
          </article>
        </div>
      )}
      {(visible.length > 0 || mine.length > 0) && (
        <ul ref={wall} tabIndex={-1} aria-labelledby="wall-title" className="paper-wall">
          {visible.map((p) => (
            <PaperCard
              key={'public-' + p.id}
              paper={display(p)}
              remove={withdrawal.canRemove(p) ? () => void withdrawal.remove(p) : undefined}
              busy={withdrawal.busy}
            />
          ))}
          {mine.map((p) => (
            <PaperCard
              key={p.id}
              paper={p}
              remove={() => {
                if (save((entries) => entries.filter((entry) => entry.id !== p.id)))
                  notify('已取下这张本地纸笺', 'note')
              }}
            />
          ))}
        </ul>
      )}
      <section className={embedded ? 'paper-desk embedded-desk' : 'panel paper-desk'} id="post">
        <div>
          <div className="code-label">
            <b>POST.02</b>
            <span>//</span>
            {loading ? 'SYNC' : local ? 'LOCAL ONLY' : 'GUESTBOOK'}
          </div>
          <h2>{embedded ? '留下一句话' : '留一张纸笺'}</h2>
          <strong className="note-mood">
            {local ? <LockKeyhole size={15} /> : <Globe size={15} />}
            {loading ? '正在连接驿站…' : local ? '仅本机可见' : '公开留言 · 无需登录'}
          </strong>
          <p>
            {local
              ? offline
                ? '驿站暂时离线，纸笺只保存在当前浏览器。'
                : mode === 'offline'
                  ? '草稿仍在本机。切回公开留言后需手动投递，本地纸笺不会上传。'
                  : '本机预览中。已保存的纸笺不会上传。'
              : '写下问候、交流想法或申请友链。投递后实时展示，请勿填写私人信息。'}
          </p>
          {!offline && (data || embedded) && (
            <button
              type="button"
              disabled={sending || !data}
              aria-hidden={!data || undefined}
              className="mode-switch"
              onClick={switchMode}
            >
              {local ? '切回公开留言' : '仅在本机预览'}
            </button>
          )}
        </div>
        <form onSubmit={post}>
          <fieldset disabled={sending}>
            <WebsiteField />
            <label className="nickname">
              昵称
              <input required name="name" maxLength={16} placeholder="怎么称呼你？" autoComplete="nickname" />
            </label>
            <fieldset>
              <legend>此刻心情</legend>
              <div className="tags">
                {moods.map((t) => (
                  <button
                    key={t}
                    type="button"
                    className="chip"
                    aria-pressed={t === mood}
                    onClick={() => setMood(t)}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </fieldset>
            <fieldset className="paper-colors">
              <legend>纸色</legend>
              <div className="tags">
                {(Object.keys(colors) as (keyof typeof colors)[]).map((c) => (
                  <button
                    key={c}
                    data-paper={c}
                    type="button"
                    className="chip"
                    aria-pressed={style === c}
                    onClick={() => setStyle(c)}
                  >
                    {colors[c]}
                  </button>
                ))}
              </div>
            </fieldset>
            <label className="message">
              一句话
              <textarea
                required
                name="message"
                maxLength={96}
                rows={3}
                placeholder="把今天的小事，留给下一阵风……"
                onChange={(event) => setLength(event.currentTarget.value.length)}
              />
            </label>
            <div className="section-head">
              <span
                className="mono"
                title="本页纸笺最多 96 个输入单位，部分表情占两格。接口最多 160 个 Unicode 字符。"
              >
                {length} / 96
              </span>
              <button className="btn primary cut" type="submit" disabled={!ready || sending || loading}>
                <Send size={16} />
                {sending ? '投递中…' : local ? '保存本地纸笺' : '公开投递纸笺'}
              </button>
            </div>
          </fieldset>
          {error && (
            <p className="desk-error" role="alert">
              {error}
            </p>
          )}
        </form>
      </section>
    </div>
  )
}
