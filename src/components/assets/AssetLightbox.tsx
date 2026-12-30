import { Download } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { notify } from '../../lib/feedback'
import { imageReferrerPolicy } from '../../lib/mediaPolicy'
import type { AssetItem } from '../../lib/showcase'
import Dialog from '../layout/Dialog'

let previewSequence = 0

function announcePreview(id: string, active: boolean) {
  globalThis.document?.dispatchEvent(new CustomEvent('kumoma:preview-audio', { detail: { id, active } }))
}

export default function AssetLightbox({ asset, close }: { asset: AssetItem; close: () => void }) {
  const audio = useRef<HTMLAudioElement>(null)
  const [previewId] = useState(() => 'preview-' + ++previewSequence)
  const [playing, setPlaying] = useState(false)
  const isAudio = asset.file && (asset.category === '音频' || /\.(?:mp3|wav|m4a|ogg)(?:[?#]|$)/i.test(asset.file))
  function preview(active: boolean) {
    setPlaying(active)
    announcePreview(previewId, active)
  }
  useEffect(() => {
    const el = audio.current
    if (!el) return
    return () => {
      el.pause()
      announcePreview(previewId, false)
    }
  }, [previewId, asset.file])

  function toggleAudio() {
    const el = audio.current
    if (!el) return
    if (!el.paused) return el.pause()
    void el.play().catch(() => {
      if (audio.current === el) notify('音频暂时无法播放，请稍后重试', 'warning')
    })
  }
  return (
    <Dialog title={asset.name} close={close} variant="lightbox">
      <img
        className="light-image"
        referrerPolicy={imageReferrerPolicy(asset.image)}
        src={asset.image}
        alt={asset.name}
      />
      {isAudio && (
        <audio
          ref={audio}
          controls
          data-music-control=""
          preload="metadata"
          src={asset.file}
          onPlay={() => preview(true)}
          onPause={() => preview(false)}
          onEnded={() => preview(false)}
          onError={() => preview(false)}
        />
      )}
      <div className="light-foot">
        <span>
          {asset.format} · {asset.size}
        </span>
        <span>{asset.license}</span>
        {isAudio && (
          <button type="button" className="btn cut preview-audio" data-music-control="" onClick={toggleAudio}>
            {playing ? '暂停音频' : '播放音频'}
          </button>
        )}
        {asset.license === '免费下载' && (
          <a
            href={asset.file || asset.image}
            rel="noopener noreferrer"
            className="btn primary cut"
            referrerPolicy={imageReferrerPolicy(asset.file || asset.image)}
            download
          >
            <Download size={16} />
            下载
          </a>
        )}
      </div>
    </Dialog>
  )
}
