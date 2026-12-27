import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Bell, BellRing, Pause, Play, ChevronsRight } from 'lucide-react'
import { site } from '../../config/site'
import { audioPolicy, compactQuery, isResumePath, isStudioPath } from '../../lib/audioPolicy'
import { notify } from '../../lib/feedback'

const offKey = 'kumoma-music-off'
const volume = 0.45
const fadeTime = 800

function rememberOff(off: boolean) {
  try {
    if (off) sessionStorage.setItem(offKey, '1')
    else sessionStorage.removeItem(offKey)
  } catch {
    // 禁用存储的浏览器仍可在站内跳转时保留播放器状态。
  }
}

// 原生 dialog 会让页面上其他控件失去交互能力。开关随弹窗移动，音源仍留在原处。
function useShortcut(playing: boolean) {
  const [dock, setDock] = useState<HTMLElement | null>(null)
  useEffect(() => {
    if (!playing) return
    const place = () => setDock(document.querySelector<HTMLElement>('dialog[open] .modal-music'))
    place()
    document.addEventListener('kumoma:dialog', place)
    document.addEventListener('astro:after-swap', place)
    return () => {
      document.removeEventListener('kumoma:dialog', place)
      document.removeEventListener('astro:after-swap', place)
    }
  }, [playing])
  return playing ? dock : null
}

// 导航的 pointerdown 发生在路由切换之前，直达简历前不提前唤醒音乐。
function leadsToResume(target: Element) {
  const link = target.closest<HTMLAnchorElement>('a[href]')
  return link && link.origin === location.origin && isResumePath(link.pathname)
}

// 首页和内页共用这一个持久化的播放器、音源与频谱分析器；起播后全站切换不断进度，仅手动关闭才停止。
export default function AudioCapsule({
  initialQuiet,
  initialCompact,
}: {
  initialQuiet: boolean
  initialCompact: boolean
}) {
  const audio = useRef<HTMLAudioElement>(null)
  const [defaultCompact, setDefaultCompact] = useState(initialCompact)
  const [folded, setFolded] = useState<boolean | null>(null)
  const compact = folded ?? defaultCompact
  const quiet = useRef(initialQuiet)
  const synth = useRef<AudioContext | null>(null)
  const analyser = useRef<AnalyserNode | null>(null)
  const gain = useRef<GainNode | null>(null)
  const bars = useRef<HTMLSpanElement>(null)
  const firstGesture = useRef<AbortController | null>(null)
  const playId = useRef(0)
  const fade = useRef(0)
  const playingRef = useRef(false)
  const [playing, setPlaying] = useState(false)
  const [sound, setSound] = useState(false)
  const [muted, setMuted] = useState(false)
  const [waiting, setWaiting] = useState(!initialQuiet)
  const dock = useShortcut(playing)

  function setPlayingState(next: boolean) {
    playingRef.current = next
    setPlaying(next)
  }

  function getContext() {
    if (!window.AudioContext) return null
    try {
      const context = (synth.current ??= new AudioContext())
      if (context.state === 'suspended') void context.resume().catch(() => {})
      return context
    } catch {
      return null
    }
  }

  function prepareMeter(el: HTMLAudioElement) {
    // 未开放跨域访问的远程音源保持原生播放。
    if (new URL(el.src).origin !== location.origin) return
    const ctx = getContext()
    if (!ctx || analyser.current) return
    const meter = ctx.createAnalyser()
    meter.fftSize = 1024
    meter.smoothingTimeConstant = 0.68
    const output = ctx.createGain()
    ctx.createMediaElementSource(el).connect(meter).connect(output).connect(ctx.destination)
    gain.current = output
    analyser.current = meter
  }

  async function start(automatic: boolean, probeOnly = false) {
    if (automatic && (quiet.current || isResumePath(location.pathname))) return
    if (!probeOnly) firstGesture.current?.abort()
    const id = ++playId.current
    if (!probeOnly) setWaiting(false)
    const el = audio.current!
    cancelAnimationFrame(fade.current)
    try {
      prepareMeter(el)
      const output = gain.current
      if (output) {
        // 用音频图增益节点完成淡入，避免将元素音量设为 0 触发静音态误判。
        el.volume = 1
        setMuted(el.muted)
        output.gain.cancelScheduledValues(output.context.currentTime)
        output.gain.value = 0
      } else {
        el.volume = 0.01
        setMuted(el.muted)
      }
      await el.play()
      if (id !== playId.current || el.paused || !el.isConnected) return
      firstGesture.current?.abort()
      setWaiting(false)
      setPlayingState(true)
      if (!automatic) rememberOff(false)
      if (output) {
        const now = output.context.currentTime
        output.gain.setValueAtTime(0, now)
        output.gain.linearRampToValueAtTime(volume, now + fadeTime / 1000)
        return
      }
      const begin = performance.now()
      function ramp(now: number) {
        if (id !== playId.current || el.paused) return
        const t = Math.max(0, Math.min(1, (now - begin) / fadeTime))
        el.volume = 0.01 + (volume - 0.01) * t * t * (3 - 2 * t)
        if (t < 1) fade.current = requestAnimationFrame(ramp)
      }
      fade.current = requestAnimationFrame(ramp)
    } catch (error) {
      if (id !== playId.current || (error instanceof DOMException && error.name === 'AbortError')) return
      setPlayingState(false)
      if (automatic && error instanceof DOMException && error.name === 'NotAllowedError') {
        if (probeOnly) setWaiting(true)
        return
      }
      notify('音频暂时不可用', 'warning', '请检查音源后再试。')
    }
  }

  function pauseTrack() {
    // 让上一页未完成的 play() 和音量渐变一并失效。
    playId.current++
    cancelAnimationFrame(fade.current)
    const output = gain.current
    if (output) {
      const now = output.context.currentTime
      output.gain.cancelScheduledValues(now)
      output.gain.setValueAtTime(0, now)
    }
    audio.current?.pause()
    setPlayingState(false)
    setWaiting(false)
  }

  function stop() {
    firstGesture.current?.abort()
    pauseTrack()
    rememberOff(true)
  }

  useEffect(() => {
    const first = new AbortController()
    const routes = new AbortController()
    firstGesture.current = first
    const viewport = matchMedia(compactQuery)
    try {
      if (sessionStorage.getItem(offKey) === '1') first.abort()
    } catch {
      // 禁用存储时仍在本次访问内记住关闭状态。
    }

    let studio = isStudioPath(location.pathname)
    function sync(pathname: string, reset = false) {
      const policy = audioPolicy(pathname, viewport.matches, first.signal.aborted)
      const nextStudio = isStudioPath(pathname)
      if (!reset && policy.quiet === quiet.current && nextStudio === studio) return
      studio = nextStudio
      quiet.current = policy.quiet
      // 6-A 策略：若音乐已开始播放，站内逛入任何页面（含简历页）都保持无缝续播，仅收起胶囊不遮挡阅读；
      // 外链直达简历且未起播时保持静默。
      if (policy.quiet && !playingRef.current) {
        pauseTrack()
        setSound(false)
      }
      setWaiting(policy.automatic && !playingRef.current)
      setDefaultCompact(policy.compact)
      setFolded(null)
    }
    sync(location.pathname, true)

    // 若浏览器媒体信任度允许直接播放，在非静默页首帧即尝试静默淡入；被拦截时保留首次交互触发。
    if (!quiet.current && !first.signal.aborted) {
      void start(true, true)
    }

    const routeOptions = { signal: routes.signal }
    document.addEventListener('astro:before-swap', (event) => sync(event.to.pathname), routeOptions)
    document.addEventListener('astro:after-swap', () => sync(location.pathname), routeOptions)
    window.addEventListener(
      'pagehide',
      () => {
        if (quiet.current && !playingRef.current) pauseTrack()
      },
      routeOptions,
    )
    window.addEventListener(
      'pageshow',
      (event) => {
        if (event.persisted) sync(location.pathname, true)
      },
      routeOptions,
    )
    viewport.addEventListener(
      'change',
      () => {
        setDefaultCompact(quiet.current || studio || viewport.matches)
        setFolded(null)
      },
      routeOptions,
    )

    function activate(event: PointerEvent | KeyboardEvent) {
      if (quiet.current || playingRef.current) return
      if (
        event.target instanceof Element &&
        (leadsToResume(event.target) ||
          event.target.closest('[data-music-control], .nav-toggle, .search-trigger, .search-modal'))
      )
        return
      if (event instanceof PointerEvent && (event.button !== 0 || !event.isPrimary)) return
      if (
        event instanceof KeyboardEvent &&
        (event.repeat ||
          event.isComposing ||
          event.ctrlKey ||
          event.metaKey ||
          event.altKey ||
          ['Shift', 'Tab', 'Escape'].includes(event.key))
      )
        return
      void start(true)
    }
    const options = { capture: true, passive: true, signal: first.signal }
    document.addEventListener('pointerdown', activate, options)
    document.addEventListener('keydown', activate, options)
    return () => {
      routes.abort()
      first.abort()
      cancelAnimationFrame(fade.current)
      void synth.current?.close()
    }
  }, [])

  useEffect(() => {
    if (!sound) return
    function chime(e: MouseEvent) {
      const ctx = synth.current
      if (
        !ctx ||
        !(e.target instanceof Element) ||
        leadsToResume(e.target) ||
        !e.target.closest('button, a')
      )
        return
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
    function stopMeter() {
      cancelAnimationFrame(frame)
      sticks.forEach((stick) => stick.style.removeProperty('--level'))
    }
    function syncMeter() {
      stopMeter()
      if (!document.hidden) frame = requestAnimationFrame(tick)
    }
    syncMeter()
    document.addEventListener('visibilitychange', syncMeter)
    return () => {
      stopMeter()
      document.removeEventListener('visibilitychange', syncMeter)
    }
  }, [playing, muted])

  const label = playing ? '关闭音乐' : '开启音乐'
  const hint = waiting ? '点击任意处播放' : playing ? '正在播放' : '音乐已关闭'
  return (
    <div
      className="audio-capsule"
      data-music-control=""
      data-playing={playing && !muted}
      data-compact={compact}
      data-adaptive={folded === null}
      role="group"
      aria-label="背景音乐"
    >
      <button
        className="record-button"
        type="button"
        aria-label={compact ? '展开音乐控制' : '收起音乐控制'}
        aria-expanded={!compact}
        onClick={() => setFolded(!compact)}
        title={compact ? '展开音乐控制 · ' + hint : '收起音乐控制'}
      >
        <span className="record" aria-hidden="true" />
        <ChevronsRight size={12} aria-hidden="true" />
      </button>
      <div className="capsule-drawer" aria-hidden={compact ? 'true' : undefined}>
        <div className="capsule-drawer-inner">
          <div className="track">
            <span>{site.now.bgm}</span>
            <small>{hint}</small>
          </div>
          <span className="waveform" ref={bars} aria-hidden="true">
            {Array.from({ length: 7 }, (_, i) => (
              <i key={i} />
            ))}
          </span>
          <button
            type="button"
            className="music-switch cut"
            tabIndex={compact ? -1 : undefined}
            onClick={() => (playing ? stop() : void start(false))}
            aria-label={label}
            title={label + ' · ' + site.now.bgm}
          >
            {playing ? <Pause size={13} fill="currentColor" /> : <Play size={13} fill="currentColor" />}
            <span>{label}</span>
          </button>
          <button
            type="button"
            className="mini-button chime"
            tabIndex={compact ? -1 : undefined}
            aria-pressed={sound}
            title={(sound ? '关闭' : '开启') + '按键音效'}
            aria-label="按键音效"
            onClick={() => {
              if (getContext()) setSound(!sound)
              else notify('当前浏览器不支持按键音效', 'warning')
            }}
          >
            {sound ? <BellRing size={16} /> : <Bell size={16} />}
          </button>
        </div>
      </div>
      <audio
        ref={audio}
        src={site.now.audio}
        preload="none"
        loop
        onPlay={(e) => setPlayingState(!e.currentTarget.paused)}
        onPause={(e) => {
          if (e.currentTarget.paused) setPlayingState(false)
        }}
        onVolumeChange={(e) => setMuted(e.currentTarget.muted || e.currentTarget.volume === 0)}
      />
      {dock &&
        createPortal(
          <button
            type="button"
            className="music-shortcut"
            data-music-control=""
            onClick={stop}
            aria-label="快捷关闭音乐"
            title="关闭音乐"
          >
            <span className="record" aria-hidden="true" />
            <span>关闭音乐</span>
            <Pause size={12} fill="currentColor" />
          </button>,
          dock,
        )}
    </div>
  )
}
