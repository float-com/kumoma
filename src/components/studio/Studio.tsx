import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type SubmitEvent } from 'react'
import {
  ArrowRight,
  ChartNoAxesCombined,
  Feather,
  FileUser,
  FolderOpen,
  KeyRound,
  Library,
  LogOut,
  NotebookPen,
  ShieldCheck,
} from 'lucide-react'
import { api, ApiError, errorText } from '../../lib/api'
import { discardDraft, guardStudio } from '../../lib/studioGuard'
import { cleanSnapshots } from '../../lib/studioSnapshots'
import NoteDesk from './NoteDesk'
import Moderation from './Moderation'
import { lazyStudio } from './lazyStudio'
import { confirmSwitch, unsavedChanges } from './studioTabs'

const ArticleEditor = lazyStudio('ArticleEditor', () => import('./ArticleEditor'))
const unavailable = () => ({
  default: () => <p role="alert">管理面板暂时无法加载，请检查连接后刷新页面。其他功能仍可使用。</p>,
})
const SettingsDesk = lazy(() => import('./SettingsDesk').catch(unavailable))
const ColumnDesk = lazy(() => import('./ColumnDesk').catch(unavailable))
const Dashboard = lazy(() => import('./Dashboard').catch(unavailable))
const key = 'kumoma-studio-session'
const customizeKey = 'kumoma-studio-customize-folded'
const tabs = [
  { label: '文章管理', icon: Feather },
  { label: '作品与素材', icon: FolderOpen },
  { label: '在线简历', icon: FileUser },
  { label: '互动与图床', icon: Library },
  { label: '看板 & 备份', icon: ChartNoAxesCombined },
]
const shortcuts = [
  { label: '首页推荐作品', tab: 1, sub: 0 },
  { label: '管理素材画廊', tab: 1, sub: 1 },
  { label: '更新在线简历', tab: 2 },
  { label: '更换专栏封面', tab: 0, sub: 1 },
  { label: '修改当前近况', tab: 4, focusNow: true },
  { label: '管理图床文件', tab: 3, sub: 2 },
]

export default function Studio() {
  const [ready, setReady] = useState(false)
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [tab, setTab] = useState(0)
  const [library, setLibrary] = useState(0)
  const [catalog, setCatalog] = useState(0)
  const [community, setCommunity] = useState(0)
  const [nowFocus, setNowFocus] = useState(0)
  const [folded, setFolded] = useState(() => {
    try {
      return localStorage.getItem(customizeKey) === '1'
    } catch {
      return false
    }
  })
  const [dirty, setDirty] = useState(false)
  const [nowDirty, setNowDirty] = useState(false)
  const [noteDirty, setNoteDirty] = useState(false)
  const [noteUploading, setNoteUploading] = useState(false)
  const [dialogDirty, setDialogDirty] = useState(false)
  const [worksDirty, setWorksDirty] = useState(false)
  const [assetsDirty, setAssetsDirty] = useState(false)
  const [resumeDirty, setResumeDirty] = useState(false)
  const [columnsDirty, setColumnsDirty] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [saving, setSaving] = useState(false)
  const changes = {
    article: dirty || dialogDirty,
    note: noteDirty || noteUploading,
    now: nowDirty,
    works: worksDirty,
    assets: assetsDirty,
    resume: resumeDirty,
    columns: columnsDirty,
    uploading,
    saving,
  }
  const unsaved = unsavedChanges(changes)
  const section = tab === 2 ? 'resume' : catalog === 0 ? 'works' : 'assets'
  const writingNote = tab === 3 && community === 0
  const subTabs =
    tab === 0
      ? ['文章库', '专栏书架']
      : tab === 1
        ? ['作品集管理', '素材库管理']
        : tab === 3
          ? ['微动态发布', '纸笺与评论', '图床管理']
          : null
  const subTab = tab === 0 ? library : tab === 1 ? catalog : community
  const dirtyRef = useRef(unsaved)
  const [navigating, setNavigating] = useState(false)
  const [expired, setExpired] = useState(false)
  const passwordField = useRef<HTMLInputElement>(null)

  function toggleCustomize() {
    setFolded(!folded)
    try {
      localStorage.setItem(customizeKey, folded ? '0' : '1')
    } catch {
      // 存储不可用时仍能在本页收起向导。
    }
  }

  function clearSettings() {
    setWorksDirty(false)
    setAssetsDirty(false)
    setResumeDirty(false)
    setColumnsDirty(false)
    setNowDirty(false)
    setNowFocus(0)
    setUploading(false)
    setSaving(false)
  }

  // 直接切到最终分区，避免主、子标签分两步切换导致重复确认或误卸载。
  function switchTo(next: number, sub?: number, focusNow = false) {
    if (next !== tab || (sub !== undefined && sub !== subTab)) {
      if (
        !confirmSwitch({
          ...changes,
          article: tab === 0 && library === 0 && changes.article,
          note: writingNote && changes.note,
        })
      )
        return
      clearSettings()
      setTab(next)
      if (sub !== undefined) {
        if (next === 0) setLibrary(sub)
        else if (next === 1) setCatalog(sub)
        else if (next === 3) setCommunity(sub)
      }
    }
    if (focusNow) setNowFocus((request) => request + 1)
  }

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
    if (!expired || navigating) return
    // 长列表隐藏后浏览器可能仍停在页脚。等子弹窗释放焦点，再对齐整块验证表单。
    const field = passwordField.current
    field?.focus({ preventScroll: true })
    field?.closest('.gate-form')?.scrollIntoView({ block: 'center', behavior: 'instant' })
  }, [expired, navigating])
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
    clearSettings()
    setNoteDirty(false)
    setNoteUploading(false)
    setDialogDirty(false)
    clear()
    setDirty(false)
    setToken('')
    setTab(0)
    setLibrary(0)
    setCatalog(0)
    setCommunity(0)
  }

  return (
    <div className="studio" inert={navigating}>
      {(!token || expired) && (
        <section className="panel gate" data-renew={expired || undefined}>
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
                  ref={passwordField}
                  type="password"
                  disabled={!ready || busy}
                  name="password"
                  required
                  maxLength={512}
                  autoComplete="current-password"
                  aria-describedby={message ? 'gate-message' : undefined}
                  placeholder="输入工坊密钥"
                />
              </label>
              {message && (
                <p id="gate-message" role="alert">
                  {message}
                </p>
              )}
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
                  disabled={saving && i !== tab}
                  onClick={() => switchTo(i)}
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
          <nav className="desk-customize" aria-label="站点装修">
            <button
              type="button"
              className="customize-toggle"
              aria-expanded={!folded}
              aria-controls="customize-actions"
              onClick={toggleCustomize}
            >
              站点装修 <span>· CUSTOMIZE</span>
            </button>
            <div id="customize-actions" hidden={folded}>
              {shortcuts.map(({ label, tab: next, sub, focusNow }) => (
                <button
                  type="button"
                  key={label}
                  disabled={saving}
                  aria-current={tab === next && (sub === undefined || sub === subTab) ? 'location' : undefined}
                  onClick={() => switchTo(next, sub, focusNow)}
                >
                  {label}
                </button>
              ))}
              <a href="/" target="_blank" rel="noopener">查看站点效果 ↗</a>
            </div>
          </nav>
          {subTabs && (
            <div className="desk-subtabs" role="group" aria-label={tabs[tab].label + '分区'}>
              {subTabs.map((label, i) => (
                <button
                  type="button"
                  key={label}
                  aria-pressed={subTab === i}
                  disabled={saving}
                  onClick={() => switchTo(tab, i)}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          <div hidden={tab !== 0 || library !== 0}>
            <ArticleEditor
              navigating={navigating}
              active={tab === 0 && library === 0 && !expired}
              token={token}
              dirty={dirty}
              setDirty={setDirty}
              setDialogDirty={setDialogDirty}
              onUnavailable={() => setDirty(false)}
            />
          </div>
          {tab === 0 && library === 1 && (
            <Suspense fallback={<p role="status">正在打开专栏书架…</p>}>
              <ColumnDesk
                section="columns"
                token={token}
                setDirty={setColumnsDirty}
                setUploading={setUploading}
                setSaving={setSaving}
              />
            </Suspense>
          )}
          {(tab === 1 || tab === 2) && (
            <Suspense fallback={<p role="status">正在加载管理面板…</p>}>
              <SettingsDesk
                key={section}
                token={token}
                section={section}
                setDirty={{ works: setWorksDirty, assets: setAssetsDirty, resume: setResumeDirty }[section]}
                setUploading={setUploading}
                setSaving={setSaving}
              />
            </Suspense>
          )}
          {(writingNote || noteDirty || noteUploading) && (
            <div hidden={!writingNote}>
              <NoteDesk token={token} setDirty={setNoteDirty} setUploading={setNoteUploading} />
            </div>
          )}
          {tab === 3 && community !== 0 && (
            <Moderation
              key={community}
              token={token}
              mode={community === 1 ? 'discussion' : 'media'}
              suspended={expired || navigating}
            />
          )}
          {tab === 4 && (
            <Suspense fallback={<p role="status">正在打开看板…</p>}>
              <Dashboard
                token={token}
                setDirty={setNowDirty}
                active={!expired && !navigating}
                focusRequest={nowFocus}
                openDiscussion={() => switchTo(3, 1)}
              />
            </Suspense>
          )}
        </div>
      )}
    </div>
  )
}
