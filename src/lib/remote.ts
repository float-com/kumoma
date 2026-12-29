import { useCallback, useEffect, useRef, useState } from 'react'
import { api, ApiError, errorText } from './api'

// 页面切换和刷新时取消前一次请求，避免较旧的响应覆盖刚刚提交的内容。
export function useRemote<T>(path: string, token?: string, poll = 0, silent = false) {
  const [data, setData] = useState<T>()
  const [error, setError] = useState('')
  const [status, setStatus] = useState<number>()
  const [pending, setPending] = useState(!!path)
  const latest = useRef<AbortController | null>(null)
  const previous = useRef({ path, token })
  const reload = useCallback(async () => {
    if (!path) return
    latest.current?.abort()
    const controller = new AbortController()
    latest.current = controller
    setPending(true)
    setStatus(undefined)
    try {
      const result = await api<T>(path, { token, signal: controller.signal, silent })
      if (controller.signal.aborted) return
      setData(result)
      setError('')
    } catch (error) {
      if (controller.signal.aborted) return
      if (silent) setData(undefined)
      setStatus(error instanceof ApiError ? error.status : undefined)
      setError(errorText(error))
    } finally {
      if (!controller.signal.aborted) setPending(false)
    }
  }, [path, token, silent])
  useEffect(() => {
    // 同一资源换令牌时延续已知权限。登出或换路径仍须清空上一份数据。
    if (path !== previous.current.path || (previous.current.token && !token)) setData(undefined)
    previous.current = { path, token }
    setError('')
    setStatus(undefined)
    if (!path) return
    if (!poll || !document.hidden) void reload()
    return () => latest.current?.abort()
  }, [path, reload])
  // 修改周期或暂停轮询不应再发一次首屏请求。页面不可见时连计时器也停掉。
  useEffect(() => {
    if (!path || !poll) return
    let timer: number | undefined
    const refresh = () => {
      if (!document.hidden) void reload()
    }
    const schedule = () => {
      clearInterval(timer)
      if (!document.hidden) timer = window.setInterval(refresh, poll)
    }
    const visibility = () => {
      schedule()
      refresh()
    }
    schedule()
    document.addEventListener('visibilitychange', visibility)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [path, reload, poll])
  // 路径刚变更时 effect 尚未发起新请求，避免短暂展示上一个资源的错误或空结果。
  const changed = path !== previous.current.path || (silent && token !== previous.current.token)
  return {
    data: changed ? undefined : data,
    error: changed ? '' : error,
    status: changed ? undefined : status,
    loading: !!path && (changed || pending),
    reload,
    setData,
  }
}

// 公开页只复用当前标签页的工坊会话，访客和禁用存储的浏览器不发管理请求。
export function useStudioPreview<T>(path: string) {
  const [token, setToken] = useState('')
  useEffect(() => {
    function sync() {
      try {
        setToken(sessionStorage.getItem('kumoma-studio-session') || '')
      } catch {
        setToken('')
      }
    }
    sync()
    if (typeof window === 'undefined' || !window.addEventListener) return
    window.addEventListener('pageshow', sync)
    return () => window.removeEventListener('pageshow', sync)
  }, [])
  return useRemote<T>(token ? path : '', token, 0, true)
}
