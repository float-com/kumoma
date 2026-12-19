import { useEffect, useRef, useState } from 'react'
import { Music2, Pause, Play, Volume2, VolumeX } from 'lucide-react'
import { site } from '../../config/site'

export default function AudioCapsule() {
  const audio = useRef<HTMLAudioElement>(null)
  const synth = useRef<AudioContext | null>(null)
  const [playing, setPlaying] = useState(false)
  const [sound, setSound] = useState(false)
  const [error, setError] = useState(false)
  useEffect(() => {
    function chime(e: MouseEvent) {
      const ctx = synth.current
      if (!ctx || !sound || !(e.target instanceof Element) || !e.target.closest('button, a')) return
      const g = ctx.createGain()
      const wave = ctx.createOscillator()
      wave.frequency.value = 880
      g.gain.setValueAtTime(0.026, ctx.currentTime)
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.2)
      wave.connect(g).connect(ctx.destination)
      wave.start()
      wave.stop(ctx.currentTime + 0.21)
    }
    document.addEventListener('click', chime)
    return () => document.removeEventListener('click', chime)
  }, [sound])
  async function toggle() {
    const el = audio.current!
    if (!el.paused) return el.pause()
    el.volume = 0.45
    try {
      await el.play()
      setError(false)
    } catch {
      setError(true)
    }
  }
  return (
    <div className="audio-capsule">
      <Music2 size={16} />
      <span>{error ? '音频不可用' : site.now.bgm}</span>
      <audio
        ref={audio}
        src={site.now.audio}
        preload="none"
        loop
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
      />
      <button
        className="mini-button"
        onClick={toggle}
        aria-label={playing ? '暂停音乐' : '播放音乐'}
        title={playing ? '暂停音乐' : '播放音乐'}
      >
        {playing ? <Pause size={14} fill="currentColor" /> : <Play size={14} fill="currentColor" />}
      </button>
      <button
        className="mini-button"
        aria-pressed={sound}
        title="按键音效"
        aria-label="按键音效"
        onClick={() => {
          if (!window.AudioContext) return
          synth.current ??= new AudioContext()
          void synth.current.resume()
          setSound(!sound)
        }}
      >
        {sound ? <Volume2 size={16} /> : <VolumeX size={16} />}
      </button>
    </div>
  )
}
