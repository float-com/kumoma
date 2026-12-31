import { RefreshCw } from 'lucide-react'
import type { ReactNode } from 'react'
import type { useRemote } from '../../lib/remote'

type Props = {
  remote: Pick<ReturnType<typeof useRemote>, 'loading' | 'error' | 'reload'>
  label: string
  children: ReactNode
  compact?: boolean
}

// 只在没有可展示内容时使用，避免把接口离线误报成「尚未发布」。
export default function RemoteNotice({ remote, label, children, compact }: Props) {
  const { loading, error, reload } = remote
  const state = loading ? 'loading' : error ? 'offline' : 'empty'
  return (
    <div
      role="status"
      data-content-state={state}
      className={compact ? 'latest-note' : 'flex flex-wrap items-center justify-center gap-x-3 py-6 text-sm'}
    >
      <span>{loading ? `正在读取${label}…` : error ? `${label}暂时离线` : children}</span>
      {state === 'offline' && (
        <button type="button" className="more min-h-9" aria-label={`重试读取${label}`} onClick={() => void reload()}>
          <RefreshCw size={14} />重试
        </button>
      )}
    </div>
  )
}
