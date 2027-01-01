import { useEffect, useState } from 'react'
import { easterEvent } from '../../lib/easterGame'
import { notify, unlock } from '../../lib/feedback'
import type { Project } from '../../config/projects'

type Console = typeof import('./PlayableConsoleModal')['ConsoleDialog']

// 即使个人站没有任何公开作品，隐藏小游戏也独立可用。
const game: Pick<Project, 'name' | 'play' | 'controls'> = {
  name: '小胡桃 · 秋日拾果记',
  play: '/demos/xiaohutao/index.html',
  controls: [
    ['←→ / AD', '移动 · Shift 闪步'],
    ['触摸 / 鼠标', '按住拖动'],
    ['空格', '暂停或继续'],
    ['R', '重开'],
  ],
}

export default function EasterGameModal() {
  const [Stage, setStage] = useState<Console | null>(null)
  useEffect(() => {
    const body = document.body
    const page = new AbortController()
    const { signal } = page
    let loading = false
    async function open() {
      if (document.body !== body) return
      delete body.dataset.easterRequest
      if (loading || document.querySelector('dialog[open]')) return
      loading = true
      try {
        const { ConsoleDialog } = await import('./PlayableConsoleModal')
        if (!signal.aborted && document.body === body && !document.querySelector('dialog[open]'))
          setStage(() => ConsoleDialog)
      } catch {
        if (!signal.aborted && document.body === body) notify('小游戏加载失败，请稍后重试', 'warning')
      } finally {
        loading = false
      }
    }
    document.addEventListener(easterEvent, open, { signal })
    if (body.dataset.easterRequest) void open()
    return () => page.abort()
  }, [])
  useEffect(() => {
    if (Stage) unlock('slacker')
  }, [Stage])
  return Stage ? <Stage game={game} close={() => setStage(null)} /> : null
}
