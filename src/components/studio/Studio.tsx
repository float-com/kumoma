import { useEffect, useLayoutEffect, useRef, useState, type SubmitEvent } from 'react'
import {
  ArrowRight,
  ChartNoAxesCombined,
  Feather,
  KeyRound,
  Library,
  LogOut,
  NotebookPen,
  Radio,
  ShieldCheck,
} from 'lucide-react'
import { api, ApiError, errorText } from '../../lib/api'
import { discardDraft, guardStudio } from '../../lib/studioGuard'
import { cleanSnapshots } from '../../lib/studioSnapshots'
import Dashboard from './Dashboard'
import NoteDesk from './NoteDesk'
import Moderation from './Moderation'
import { lazyStudio } from './lazyStudio'

const ArticleEditor = lazyStudio('ArticleEditor', () => import('./ArticleEditor'))
const key = 'kumoma-studio-session'
const tabs = [
  { label: '文章管理', icon: Feather },
  { label: '微动态发布', icon: Radio },
  { label: '纸笺 & 图床管理', icon: Library },
  { label: '看板 & 备份', icon: ChartNoAxesCombined },
]

export default function Studio() {
  const [ready, setReady] = useState(false)
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [tab, setTab] = useState(0)
  const [dirty, setDirty] = useState(false)
  const [nowDirty, setNowDirty] = useState(false)
  const [noteDirty, setNoteDirty] = useState(false)
  const [noteUploading, setNoteUploading] = useState(false)
  const [dialogDirty, setDialogDirty] = useState(false)
  const unsaved = dirty || dialogDirty || noteDirty || noteUploading || nowDirty
  const dirtyRef = useRef(unsaved)
  const [navigating, setNavigating] = useState(false)
  const [expired, setExpired] = useState(false)

  function clear() {
    try {
      sessionStorage.removeItem(key)
    } catch {
      /* 关闭存储时仅使用组件内存 */
    }
  }

  useEffect(() => {
    cleanSnapshots()
    setReady(true)
    const controller = new AbortController()
    let saved = ''
    try {
      saved = sessionStorage.getItem(key) || ''
    } catch {}
    if (saved) {
      setBusy(true)
      void api('/api/auth/me', { token: saved, signal: controller.signal })
        .then(() => {
          if (!controller.signal.aborted) setToken(saved)
        })
        .catch((error) => {
          if (controller.signal.aborted) return
          if (error instanceof ApiError && error.status === 401) clear()
          setMessage(errorText(error))
        })
        .finally(() => {
          if (!controller.signal.aborted) setBusy(false)
        })
    }
    return () => controller.abort()
  }, [])
  useLayoutEffect(() => {
    if (!token) return
    function lock(event: Event) {
      if ((event as CustomEvent<{ token: string }>).detail?.token !== token) return
      clear()
      setExpired(true)
      setMessage('验证已过期，请再次输入密钥。')
    }
    document.addEventListener('kumoma:auth-expired', lock)
    return () => document.removeEventListener('kumoma:auth-expired', lock)
  }, [token])
  useLayoutEffect(() => {
    dirtyRef.current = unsaved
  }, [unsaved])
  useEffect(() => guardStudio(() => dirtyRef.current, setNavigating), [])

  async function login(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const form = event.currentTarget
    const password = new FormData(form).get('password')
    setBusy(true)
    setMessage('')
    try {
      const result = await api<{ access_token: string }>('/api/auth/login', {
        method: 'POST',
        body: { password },
      })
      try {
        sessionStorage.setItem(key, result.access_token)
      } catch {}
      form.reset()
      setToken(result.access_token)
      setExpired(false)
    } catch (error) {
      setMessage(errorText(error))
    } finally {
      setBusy(false)
    }
  }

  function logout() {
    if (unsaved && !confirm('有更改尚未保存，确定退出并舍弃本次更改？')) return
    discardDraft()
    setNowDirty(false)
    setNoteDirty(false)
    setNoteUploading(false)
    setDialogDirty(false)
    clear()
    setDirty(false)
    setToken('')
    setTab(0)
  }

  return (
    <div className="studio" inert={navigating}>
      {(!token || expired) && (
        <section className="panel gate">
          <div className="gate-landscape">
            <div className="code-label">
              <b>SYS.02</b>
              <span>//</span> WRITING ROOM
            </div>
            <div>
              <span lang="ja">雲間の光</span>
              <strong>云隙写作台</strong>
              <p>一页新纸，一盏暖茶。</p>
            </div>
            <small> KUMOMA　/　ATELIER </small>
          </div>
          <div className="gate-form">
            <span className="gate-key">
              <KeyRound size={25} />
            </span>
            <h1>工坊密钥验证</h1>
            <p>仅限站长进入。验证后可发布内容、查看访问趋势和备份数据。</p>
            <form method="post" onSubmit={login}>
              <label>
                管理密码
                <input
                  type="password"
                  disabled={!ready || busy}
                  name="password"
                  required
                  maxLength={512}
                  autoComplete="current-password"
                  placeholder="输入工坊密钥"
                />
              </label>
              {message && <p role="alert">{message}</p>}
              <button className="btn primary cut" type="submit" disabled={!ready || busy}>
                {busy ? '正在验证…' : '进入写作台'}
                <ArrowRight size={17} />
              </button>
            </form>
            <small>
              <ShieldCheck size={15} />
              仅在当前标签页保留登录状态
            </small>
          </div>
        </section>
      )}
      {token && (
        <div hidden={expired}>
          <header className="desk-header">
            <div>
              <div className="code-label">
                <b>SYS.02</b>
                <span>//</span> STUDIO
              </div>
              <h1>
                <NotebookPen size={27} />
                云隙写作台
              </h1>
            </div>
            <div className="desk-tabs" role="group" aria-label="管理功能">
              {tabs.map(({ label, icon: Icon }, i) => (
                <button
                  key={label}
                  type="button"
                  aria-pressed={i === tab}
                  className="cut"
                  onClick={() => {
                    if (tab === i) return
                    if (nowDirty && !confirm('近况尚未保存，确定放弃更改？')) return
                    setNowDirty(false)
                    setTab(i)
                  }}
                >
                  <Icon size={16} />
                  {label}
                </button>
              ))}
            </div>
            <button type="button" className="more" onClick={logout}>
              <LogOut size={16} />
              退出
            </button>
          </header>
          <div hidden={tab !== 0}>
            <ArticleEditor
              navigating={navigating}
              active={tab === 0 && !expired}
              token={token}
              dirty={dirty}
              setDirty={setDirty}
              setDialogDirty={setDialogDirty}
              onUnavailable={() => setDirty(false)}
            />
          </div>
          {(tab === 1 || noteDirty || noteUploading) && (
            <div hidden={tab !== 1}>
              <NoteDesk token={token} setDirty={setNoteDirty} setUploading={setNoteUploading} />
            </div>
          )}
          {tab === 2 && <Moderation token={token} />}
          {tab === 3 && <Dashboard token={token} setDirty={setNowDirty} />}
        </div>
      )}
    </div>
  )
}
