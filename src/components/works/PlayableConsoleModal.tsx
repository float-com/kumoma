import { useEffect, useRef, useState } from 'react'
import { Play, Maximize, RotateCcw, ExternalLink } from 'lucide-react'
import type { Project } from '../../config/projects'
import Dialog from '../layout/Dialog'

type Game = Pick<Project, 'name' | 'play' | 'controls'>

export default function PlayableConsoleModal({ game }: { game: Game }) {
  const [open, setOpen] = useState(false)
  const [ready, setReady] = useState(false)
  useEffect(() => setReady(true), [])
  if (!game.play) return null
  return (
    <>
      <button className="btn primary cut" disabled={!ready} onClick={() => setOpen(true)}>
        <Play size={16} fill="currentColor" />
        立即试玩
      </button>
      {open && <ConsoleDialog game={game} close={() => setOpen(false)} />}
    </>
  )
}

// 作品卡与隐藏入口共用同一套按键、全屏与音乐停播控件。
export function ConsoleDialog({ game, close }: { game: Game; close: () => void }) {
  const [session, restart] = useState(0)
  const frame = useRef<HTMLIFrameElement>(null)
  useEffect(() => {
    function receive(e: MessageEvent) {
      if (
        e.origin === location.origin &&
        e.source === frame.current?.contentWindow &&
        e.data === 'kumoma:close-demo'
      )
        close()
    }
    window.addEventListener('message', receive)
    return () => window.removeEventListener('message', receive)
  }, [close])
  if (!game.play) return null
  return (
    <Dialog variant="console-modal" close={close} title={game.name}>
      <iframe
        ref={frame}
        key={session}
        title={game.name}
        src={game.play}
        allowFullScreen
        onLoad={() => frame.current?.focus()}
      />
      <div className="controls">
        {game.controls?.map(([key, desc]) => (
          <div key={key}>
            <kbd>{key}</kbd>
            {desc}
          </div>
        ))}
        <button
          className="icon-button"
          aria-label="重新开始"
          title="重新开始"
          onClick={() => restart((n) => n + 1)}
        >
          <RotateCcw size={17} />
        </button>
        <a
          className="icon-button"
          href={game.play}
          title="在新窗口打开"
          aria-label="在新窗口打开"
          target="_blank"
          rel="noopener noreferrer"
        >
          <ExternalLink size={17} />
        </a>
        <button
          className="icon-button"
          aria-label="全屏"
          title="全屏"
          onClick={() => {
            const el = frame.current
            if (el?.requestFullscreen)
              void el.requestFullscreen().catch(() => window.open(game.play, '_blank', 'noopener'))
            else window.open(game.play, '_blank', 'noopener')
          }}
        >
          <Maximize size={17} />
        </button>
      </div>
    </Dialog>
  )
}
