import { useEffect, useRef, useState } from 'react'
import { Music2, Pause, Play, Volume2, VolumeX } from 'lucide-react'
import { site } from '../../config/site'
import { notify } from '../../lib/feedback'

// 这个 island 在首页补给站与内页顶栏之间移动。音频和频谱分析器始终只有一份。
export default function AudioCapsule() {
  const audio = useRef<HTMLAudioElement>(null)
  const synth = useRef<AudioContext | null>(null)
  const analyser = useRef<AnalyserNode | null>(null)
  const bars = useRef<HTMLSpanElement>(null)
  const [playing, setPlaying] = useState(false)
  const [sound, setSound] = useState(false)
  const [muted, setMuted] = useState(false)

  function getContext() {
    if (!window.AudioContext) return null
    const context = (synth.current ??= new AudioContext())
    if (context.state === 'suspended') void context.resume()
    return context
  }

  useEffect(
    () => () => {
      void synth.current?.close()
    },
    [],
  )
  useEffect(() => {
    if (!sound) return
    function chime(e: MouseEvent) {
      const ctx = synth.current
      if (!ctx || !(e.target instanceof Element) || !e.target.closest('button, a')) return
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

  useEffect(() => {
    const meter = analyser.current
    if (!playing || muted || !meter || !bars.current) return
    const sticks = [...bars.current.querySelectorAll('i')]
    const data = new Uint8Array(meter.frequencyBinCount)
    const reduce = matchMedia('(prefers-reduced-motion: reduce)')
    let frame = 0,
      last = 0
    function tick(time: number) {
      frame = requestAnimationFrame(tick)
      if (time - last < 48) return
      last = time
      meter!.getByteFrequencyData(data)
      sticks.forEach((stick, i) => {
        const start = 3 + i * 3
        const peak = Math.max(data[start], data[start + 1], data[start + 2])
        stick.style.setProperty('--level', String(Math.max(0.14, peak / 255)))
      })
    }
    function stop() {
      cancelAnimationFrame(frame)
      sticks.forEach((stick) => stick.style.removeProperty('--level'))
    }
    function sync() {
      stop()
      if (!reduce.matches && !document.hidden) frame = requestAnimationFrame(tick)
    }
    sync()
    document.addEventListener('visibilitychange', sync)
    reduce.addEventListener('change', sync)
    return () => {
      stop()
      reduce.removeEventListener('change', sync)
      document.removeEventListener('visibilitychange', sync)
    }
  }, [playing, muted])

  async function toggle() {
    const el = audio.current!
    if (!el.paused) return el.pause()
    el.volume = 0.45
    try {
      // 外部音源若未开放跨域读取，保持原生播放。
      if (!analyser.current && new URL(el.src).origin === location.origin) {
        const ctx = getContext()
        if (ctx) {
          const meter = ctx.createAnalyser()
          meter.fftSize = 1024
          meter.smoothingTimeConstant = 0.68
          ctx.createMediaElementSource(el).connect(meter).connect(ctx.destination)
          analyser.current = meter
        }
      }
      await el.play()
    } catch {
      notify('音频暂时不可用', 'warning', '请检查音源后再试。')
    }
  }
  const label = playing ? '暂停音乐' : '播放音乐'
  return (
    <div className="audio-capsule" data-playing={playing && !muted}>
      <Music2 size={16} />
      <span className="track">{site.now.bgm}</span>
      <span className="waveform" ref={bars} aria-hidden="true">
        {Array.from({ length: 7 }, (_, i) => (
          <i key={i} />
        ))}
      </span>
      <audio
        ref={audio}
        src={site.now.audio}
        preload="none"
        loop
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onVolumeChange={(e) => setMuted(e.currentTarget.muted || e.currentTarget.volume === 0)}
      />
      <button
        className="mini-button"
        onClick={toggle}
        aria-pressed={playing}
        aria-label={label}
        title={label + ' · ' + site.now.bgm}
      >
        {playing ? <Pause size={14} fill="currentColor" /> : <Play size={14} fill="currentColor" />}
      </button>
      <button
        className="mini-button"
        aria-pressed={sound}
        title="按键音效"
        aria-label="按键音效"
        onClick={() => {
          if (getContext()) setSound(!sound)
        }}
      >
        {sound ? <Volume2 size={16} /> : <VolumeX size={16} />}
      </button>
    </div>
  )
}
