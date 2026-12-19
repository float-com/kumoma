import { useEffect, useRef, useState } from 'react'
import { Play, Maximize, RotateCcw, ExternalLink } from 'lucide-react'
import type { Project } from '../../config/projects'
import Dialog from '../layout/Dialog'

export default function PlayableConsoleModal({
  game,
  label = '启动试玩控制台',
}: {
  label?: string
  game: Pick<Project, 'name' | 'play' | 'controls'>
}) {
  const [open, setOpen] = useState(false)
  const [ready, setReady] = useState(false)
  const [session, restart] = useState(0)
  const frame = useRef<HTMLIFrameElement>(null)
  useEffect(() => {
    setReady(true)
    function receive(e: MessageEvent) {
      if (
        e.origin === location.origin &&
        e.source === frame.current?.contentWindow &&
        e.data === 'kumoma:close-demo'
      )
        setOpen(false)
    }
    window.addEventListener('message', receive)
    return () => window.removeEventListener('message', receive)
  }, [])
  if (!game.play) return null
  return (
    <>
      <button className="btn primary cut" disabled={!ready} onClick={() => setOpen(true)}>
        <Play size={16} fill="currentColor" />
        {label}
      </button>
      {open && (
        <Dialog variant="console-modal" close={() => setOpen(false)} title={`${game.name} · 试玩控制台`}>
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
              rel="noreferrer"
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
      )}
    </>
  )
}
