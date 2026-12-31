import '../../styles/studio-dashboard.css'
import { useEffect, useRef, useState, type SubmitEvent } from 'react'
import { Archive, ArrowUpRight, Download, Save, Star } from 'lucide-react'
import { site } from '../../config/site'
import { api, ApiError, errorText, type SiteNow } from '../../lib/api'
import { useRemote } from '../../lib/remote'
import { notify } from '../../lib/feedback'
import Visits from './Visits'
import { useFormRevision, useSessionGuard } from './useFormRevision'

type Props = {
  token: string
  setDirty: (dirty: boolean) => void
  active: boolean
  focusRequest: number
}

function NowEditor({ token, setDirty, active, focusRequest }: Props) {
  const { data, error, reload, setData } = useRemote<Partial<SiteNow>>('/api/site-now')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const [conflict, setConflict] = useState(false)
  const now = { ...site.now, ...data }
  const { changed, checkpoint, session } = useFormRevision(token, setDirty, () => setBusy(false))
  const panel = useRef<HTMLElement>(null)
  const focused = useRef(0)

  // 等待懒加载和近况读取完成。每次主动跳转只定位一次，保存和重新渲染不抢焦点。
  useEffect(() => {
    if (!active || !focusRequest || focused.current === focusRequest || busy || (!data && !error)) return
    panel.current?.scrollIntoView({ block: 'start', behavior: 'instant' })
    const input = panel.current?.querySelector<HTMLInputElement>('input[name="focus"]')
    if (input) {
      focused.current = focusRequest
      input.focus({ preventScroll: true })
    }
  }, [active, focusRequest, busy, data, error])

  async function readLatest() {
    if (busy) return
    const current = checkpoint()
    const sameSession = session()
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
      if (sameSession()) setBusy(false)
    }
  }

  async function save(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || !data || conflict) return
    const current = checkpoint()
    const sameSession = session()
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
      try {
        if (typeof BroadcastChannel !== 'undefined') {
          const channel = new BroadcastChannel('kumoma-site-now')
          try {
            channel.postMessage('refresh')
          } finally {
            channel.close()
          }
        }
      } catch {
        // 近况已经保存，首页仍可通过轮询刷新。
      }
    } catch (e) {
      if (current()) {
        setFailure(errorText(e))
        setConflict(e instanceof ApiError && e.status === 409)
      }
    } finally {
      if (sameSession()) setBusy(false)
    }
  }

  return (
    <section ref={panel} className="panel dashboard-now">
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

const backupKey = 'kumoma-last-backup'
function Backup({ token }: Pick<Props, 'token'>) {
  const [last, setLast] = useState(() => {
    try {
      return localStorage.getItem(backupKey) || ''
    } catch {
      return ''
    }
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const session = useSessionGuard(token, () => setBusy(false))
  async function download() {
    if (busy) return
    const current = session()
    setBusy(true)
    setError('')
    try {
      const { blob, filename } = await api<{ blob: Blob; filename: string }>('/api/studio/backup.zip', {
        token,
        zip: true,
        timeout: 180000,
      })
      if (!current()) return
      const link = document.createElement('a')
      const url = URL.createObjectURL(blob)
      link.href = url
      link.download = filename
      document.body.append(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 30000)
      const time = new Date().toLocaleString('zh-CN', { hour12: false })
      setLast(time)
      try {
        localStorage.setItem(backupKey, time)
      } catch {
        /* 禁用存储时仅在本次显示 */
      }
      notify('备份包已生成', 'note', filename)
    } catch (e) {
      if (current()) setError(errorText(e))
    } finally {
      if (current()) setBusy(false)
    }
  }
  return (
    <section className="panel dashboard-backup">
      <h2>
        <Archive size={20} />
        数据备份
      </h2>
      <p>
        一键将文章、评论、点赞与全部站点配置打包存档为 .zip（不含图床原文件），用于换服务器迁移或误删恢复。
      </p>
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
      <p className="dashboard-hint">压缩包包含私密内容，请妥善保管。静态源码与图床原文件需单独备份。</p>
      <small className="dashboard-hint">本机上次发起下载 · {last || '暂无记录'}</small>
      {error && <p role="alert">{error}</p>}
      <button type="button" className="btn primary cut" disabled={busy} onClick={download}>
        <Download size={17} />
        {busy ? '正在打包…' : '一键下载全站备份 (.zip)'}
      </button>
    </section>
  )
}

export default function Dashboard(props: Props & { openDiscussion: () => void }) {
  return (
    <div className="dashboard">
      <Visits token={props.token} active={props.active} openDiscussion={props.openDiscussion} />
      <NowEditor {...props} />
      <Backup token={props.token} />
    </div>
  )
}
