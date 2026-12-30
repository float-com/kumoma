import { useEffect } from 'react'
import { useRemote } from './remote'

// 跨标签仅传递刷新信号，公开页始终从公开接口读取配置。
export function useLiveSetting<T>(key: 'columns' | 'resume') {
  const remote = useRemote<T>('/api/' + key)
  const { reload } = remote
  useEffect(() => {
    if (typeof document === 'undefined' || !document.addEventListener) return
    let channel: BroadcastChannel | undefined
    try {
      if (window.BroadcastChannel) {
        channel = new BroadcastChannel('kumoma-' + key)
        channel.onmessage = () => void reload()
      }
    } catch {
      // 无跨标签权限时，在访客切回页面时更新。
    }
    const onVisible = () => {
      if (!document.hidden && !channel) void reload()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      try {
        channel?.close()
      } catch {
        // 受限窗口可能拒绝关闭通道，仍需移除页面监听。
      }
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [key, reload])
  return remote
}
