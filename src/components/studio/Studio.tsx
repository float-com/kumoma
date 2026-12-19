import { useEffect, useState, type SubmitEvent } from 'react'
import {
  ArrowRight,
  Feather,
  KeyRound,
  Library,
  LogOut,
  NotebookPen,
  Radio,
  ShieldCheck,
} from 'lucide-react'
import { api, errorText } from '../../lib/api'
import ArticleEditor from './ArticleEditor'
import NoteDesk from './NoteDesk'
import Moderation from './Moderation'

const key = 'kumoma-studio-session'
const tabs = [
  { label: '写文章', icon: Feather },
  { label: '微动态发布', icon: Radio },
  { label: '纸笺 & 图床管理', icon: Library },
]

export default function Studio() {
  const [ready, setReady] = useState(false)
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [tab, setTab] = useState(0)
  const [dirty, setDirty] = useState(false)
  const [expired, setExpired] = useState(false)

  function clear() {
    try {
      sessionStorage.removeItem(key)
    } catch {
      /* 关闭存储时仅使用组件内存 */
    }
  }

  useEffect(() => {
    setReady(true)
    const controller = new AbortController()
    const lock = () => {
      clear()
      setExpired(true)
      setMessage('验证已过期，请再次输入密钥。')
    }
    document.addEventListener('kumoma:auth-expired', lock)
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
          if (!controller.signal.aborted) setMessage(errorText(error))
        })
        .finally(() => setBusy(false))
    }
    return () => {
      controller.abort()
      document.removeEventListener('kumoma:auth-expired', lock)
    }
  }, [])
  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault()
    }
    const navigate = (e: Event) => {
      if (!confirm('文章尚未保存，确定离开写作台？')) e.preventDefault()
    }
    window.addEventListener('beforeunload', warn)
    document.addEventListener('astro:before-preparation', navigate)
    return () => {
      window.removeEventListener('beforeunload', warn)
      document.removeEventListener('astro:before-preparation', navigate)
    }
  }, [dirty])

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
    if (dirty && !confirm('文章尚未保存，确定退出并舍弃本次更改？')) return
    clear()
    setDirty(false)
    setToken('')
    setTab(0)
  }

  return (
    <div className="studio">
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
            <p>仅限站长进入。验证后可撰写手记、发布动态和管理纸笺。</p>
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
                  onClick={() => setTab(i)}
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
            <ArticleEditor token={token} dirty={dirty} setDirty={setDirty} />
          </div>
          {tab === 1 && <NoteDesk token={token} />}
          {tab === 2 && <Moderation token={token} />}
        </div>
      )}
    </div>
  )
}
