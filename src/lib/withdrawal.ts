import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { api, ApiError, errorText, type GuestMessage } from './api'
import { notify } from './feedback'
import { useStudioPreview } from './remote'

type Entry = Pick<GuestMessage, 'id' | 'created_at'>
export type Created<T> = T & { delete_token?: string }
type Receipts = Record<string, string>
const identity = (entry: Entry) => entry.id + ':' + entry.created_at

// 同一编号的旧库记录不能给恢复后的另一条留言显示删除入口。
function readReceipts(key: string): Receipts {
  const saved = JSON.parse(localStorage.getItem(key) || '{}')
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return {}
  return Object.fromEntries(
    Object.entries(saved as Receipts)
      .filter(([id, token]) => /^\d+:/.test(id) && typeof token === 'string' && /^[a-f0-9]{64}$/.test(token))
      .slice(-100),
  )
}

export function useWithdrawal<T extends Entry>(
  path: string,
  setData: Dispatch<SetStateAction<T[] | undefined>>,
  reload: () => Promise<void>,
) {
  const paper = path === '/api/guestbook'
  const key = paper ? 'kumoma-guestbook-tokens' : 'kumoma-comment-tokens'
  const [receipts, setReceipts] = useState<Receipts>({})
  // 有的浏览器允许读但拒绝写（配额用尽）。不能用磁盘旧值覆盖本页新收到的凭证。
  const localOnly = useRef<Receipts | null>(null)
  const [busy, setBusy] = useState(false)
  const request = useRef<AbortController | null>(null)
  const admin = useStudioPreview<{ role: string }>('/api/auth/me')
  const [expired, setExpired] = useState(false)
  const owner = !expired && admin.data?.role === 'admin'

  useEffect(() => {
    setBusy(false)
    function read(event?: StorageEvent) {
      if (event?.key && event.key !== key) return
      try {
        if (event) localOnly.current = null
        setReceipts(localOnly.current ?? readReceipts(key))
      } catch {
        /* 受限环境下仅在当前页面保存。 */
      }
    }
    read()
    window.addEventListener('storage', read)
    return () => {
      window.removeEventListener('storage', read)
      request.current?.abort()
      request.current = null
    }
  }, [key, path])

  function remember(entry: Entry, token?: string, mounted = true) {
    let current = receipts
    try {
      current = localOnly.current ?? readReceipts(key)
    } catch {
      /* 存储不可用时仍保留当前页面的撤回能力。 */
    }
    const id = identity(entry)
    const updated = { ...current }
    delete updated[id]
    if (token) updated[id] = token
    const next = Object.fromEntries(Object.entries(updated).slice(-100))
    if (mounted) setReceipts(next)
    try {
      localStorage.setItem(key, JSON.stringify(next))
      localOnly.current = null
    } catch {
      localOnly.current = next
      if (mounted && token) notify('本机存储不可用', 'warning', '仅能在离开当前页面前撤回。')
    }
  }

  async function remove(entry: Entry) {
    const receipt = receipts[identity(entry)]
    if (request.current || (!owner && !receipt)) return
    if (!window.confirm(paper ? '确认取下这张公开纸笺吗？' : '确认删除这条评论吗？')) return
    const controller = new AbortController()
    request.current = controller
    setBusy(true)
    try {
      const options = { method: 'DELETE', signal: controller.signal, silent: true } as const
      if (receipt) {
        await api(path + '/' + entry.id, { ...options, deleteToken: receipt })
      } else {
        const token = sessionStorage.getItem('kumoma-studio-session')
        if (!token) throw new ApiError('请重新登录写作台', 401)
        const url = '/api/studio/' + (paper ? 'guestbook/' : 'comments/') + entry.id
        await api(url + '?expected_created_at=' + encodeURIComponent(entry.created_at), { ...options, token })
      }
      if (controller.signal.aborted) return
      if (receipt) remember(entry)
      setData((list) => list?.filter((row) => identity(row) !== identity(entry)))
      notify(paper ? '纸笺已取下' : '评论已删除', 'note')
      void reload()
    } catch (error) {
      if (controller.signal.aborted) return
      if (error instanceof ApiError) {
        if (error.status === 401) setExpired(true)
        if (receipt && (error.status === 403 || error.status === 404)) remember(entry)
        if (error.status === 404 || error.status === 409) void reload()
      }
      notify(errorText(error), 'warning')
    } finally {
      if (request.current === controller) {
        request.current = null
        setBusy(false)
      }
    }
  }

  return { busy, remember, remove, canRemove: (entry: Entry) => owner || !!receipts[identity(entry)] }
}
