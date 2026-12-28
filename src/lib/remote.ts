import { useCallback, useEffect, useRef, useState } from 'react'
import { api, errorText } from './api'

// 页面切换和刷新时取消前一次请求，避免较旧的响应覆盖刚刚提交的内容。
export function useRemote<T>(path: string, token?: string, poll = 0) {
  const [data, setData] = useState<T>()
  const [error, setError] = useState('')
  const latest = useRef<AbortController | null>(null)
  const previous = useRef({ path, token })
  const reload = useCallback(async () => {
    if (!path) return
    latest.current?.abort()
    const controller = new AbortController()
    latest.current = controller
    try {
      const result = await api<T>(path, { token, signal: controller.signal })
      if (controller.signal.aborted) return
      setData(result)
      setError('')
    } catch (error) {
      if (!controller.signal.aborted) setError(errorText(error))
    }
  }, [path, token])
  useEffect(() => {
    // 同一资源换令牌时延续已知权限。登出或换路径仍须清空上一份数据。
    if (path !== previous.current.path || (previous.current.token && !token)) setData(undefined)
    previous.current = { path, token }
    setError('')
    if (!path) return
    void reload()
    const refresh = () => {
      if (!document.hidden) void reload()
    }
    const timer = poll ? window.setInterval(refresh, poll) : undefined
    if (poll) document.addEventListener('visibilitychange', refresh)
    return () => {
      latest.current?.abort()
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [path, reload, poll])
  return { data, error, reload, setData }
}
