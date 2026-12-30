import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Bell, BellRing, Pause, Play, ChevronsRight } from 'lucide-react'
import { site } from '../../config/site'
import {
  audioDock,
  audioOnEntry,
  audioPolicy,
  expandedQuery,
  isResumePath,
  isStudioPath,
} from '../../lib/audioPolicy'
import { notify } from '../../lib/feedback'

const offKey = 'kumoma-music-off'
const volume = 0.45
const fadeTime = 800
const duckTime = 90 // 为原生静音回调预留调度时间，整体控制在 120ms 内。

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
    if (!playing) {
      setDock(null)
      return
    }
    const place = () =>
      setDock(
        document.querySelector<HTMLElement>('dialog[open] .modal-music') ??
          document.querySelector<HTMLElement>('.writer-music'),
      )
    place()
    document.addEventListener('kumoma:dialog', place)
    document.addEventListener('kumoma:writer-music', place)
    document.addEventListener('astro:after-swap', place)
    return () => {
      document.removeEventListener('kumoma:dialog', place)
      document.removeEventListener('kumoma:writer-music', place)
      document.removeEventListener('astro:after-swap', place)
    }
  }, [playing])
  return playing && dock?.isConnected ? dock : null
}

const actions = [
  'main form :is(button, input:not([type=hidden]), textarea, select)',
  'main .section-head a.more',
  'main .section-head button',
  '.copy-val',
  '.feed-copy',
  '[data-copy-post-link]',
  '[data-copy-resume]',
  '.code-tools button',
  '.game-info .actions :is(a,button)',
  '.moderation .section-head button',
  '.desk-header > button',
  '.desk-tabs button',
  '.desk-subtabs button',
  '.settings-actions button',
  '.stats-header button',
  '.chart-period',
  '.recent-activity button',
  '.stats-rankings ol',
  '.dashboard-backup button',
  '.writer-actions button',
  '.library-panel .library-list .row-remove',
  '[data-leaf-relay]',
  '.footer > a',
  '.withdraw-paper',
  '.withdraw-reply',
].join(',')

function useSafePosition(prefersCompact: boolean) {
  const capsule = useRef<HTMLDivElement>(null)
  const manual = useRef(false)
  const [autoFold, setAutoFold] = useState(false)
  useEffect(() => {
    const panel = capsule.current
    const drawer = panel?.querySelector<HTMLElement>('.capsule-drawer-inner')
    if (!panel || !drawer) return
    let frame = 0
    let release = 0
    let placement = { folded: false, lift: 0 }
    let lastScroll = 0
    const measure = () => {
      frame = 0
      if (!panel.offsetWidth) return
      const style = getComputedStyle(panel)
      const area = {
        left: parseFloat(style.marginLeft),
        right: document.documentElement.clientWidth - parseFloat(style.marginRight),
        top: parseFloat(style.marginTop),
        bottom: window.innerHeight - parseFloat(style.marginBottom),
      }
      const height = panel.offsetHeight
      const width = height + (prefersCompact ? 0 : drawer.offsetWidth)
      const boxes = [...document.querySelectorAll<HTMLElement>(actions)]
        .filter(
          (node) =>
            node.checkVisibility?.({ contentVisibilityAuto: true }) !== false &&
            node.offsetWidth &&
            !node.closest('dialog, [inert], [hidden]'),
        )
        .map((node) => node.getBoundingClientRect())
      const next = audioDock(
        boxes,
        { width, height },
        area,
        placement,
        manual.current || !!drawer.querySelector(':focus-visible'),
      )
      const quiet = 220 - (performance.now() - lastScroll)
      window.clearTimeout(release)
      if (placement.folded && !next.folded && quiet > 0 && !manual.current) {
        next.folded = true
        release = window.setTimeout(schedule, quiet)
      }
      if (next.lift !== placement.lift) {
        panel.style.setProperty('--dock-lift', next.lift + 'px')
        panel.toggleAttribute('data-raised', next.lift > 0)
      }
      setAutoFold(next.folded)
      placement = next
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(measure)
    }
    function scroll() {
      manual.current = false
      lastScroll = performance.now()
      schedule()
    }
    function interact(event: Event) {
      if (event.target instanceof Element && !event.target.closest('.ginkgo-stage')) schedule()
    }
    const resize = new ResizeObserver(schedule)
    const page = (event?: Event) => {
      if (event) manual.current = false
      resize.disconnect()
      resize.observe(document.body)
      resize.observe(drawer)
      schedule()
    }
    page()
    window.addEventListener('resize', scroll)
    window.addEventListener('scroll', scroll, { passive: true })
    document.addEventListener('astro:page-load', page)
    document.addEventListener('focusin', interact)
    document.addEventListener('click', interact)
    return () => {
      resize.disconnect()
      cancelAnimationFrame(frame)
      window.clearTimeout(release)
      window.removeEventListener('resize', scroll)
      window.removeEventListener('scroll', scroll)
      document.removeEventListener('astro:page-load', page)
      document.removeEventListener('focusin', interact)
      document.removeEventListener('click', interact)
      panel.removeAttribute('data-raised')
      panel.style.removeProperty('--dock-lift')
    }
  }, [prefersCompact])
  return {
    capsule,
    compact: prefersCompact || autoFold,
    reveal() {
      manual.current = true
      setAutoFold(false)
    },
  }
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
  const { capsule, compact, reveal } = useSafePosition(folded ?? defaultCompact)
  const quiet = useRef(initialQuiet)
  const synth = useRef<AudioContext | null>(null)
  const analyser = useRef<AnalyserNode | null>(null)
  const gain = useRef<GainNode | null>(null)
  const bars = useRef<HTMLSpanElement>(null)
  const firstGesture = useRef<AbortController | null>(null)
  const playId = useRef(0)
  const pending = useRef<number | null>(null)
  const userOff = useRef(false)
  const mediaFailed = useRef(false)
  const fade = useRef(0)
  const previews = useRef(new Set<string>())
  const duckedByPreview = useRef(false)
  const duckTimer = useRef(0)
  const playingRef = useRef(false)
  const [playing, setPlaying] = useState(false)
  const [sound, setSound] = useState(false)
  const [muted, setMuted] = useState(false)
  const [waiting, setWaiting] = useState(!initialQuiet)
  const dock = useShortcut(playing)

  function setPlayingState(next: boolean) {
    if (!next && duckedByPreview.current) clearDuck()
    playingRef.current = next
    setPlaying(next)
  }

  function stopAutomaticPlayback() {
    mediaFailed.current = true
    firstGesture.current?.abort()
    setWaiting(false)
    setPlayingState(false)
  }

  async function getContext() {
    if (!window.AudioContext) return null
    let timer: number | undefined
    try {
      const ctx = (synth.current ??= new AudioContext())
      if (ctx.state !== 'running') {
        // 某些浏览器把 resume 挂到下一次交互。未接图时仍可通过原生音量淡入。
        await Promise.race([
          ctx.resume(),
          new Promise<void>((resolve) => {
            timer = window.setTimeout(resolve, 600)
          }),
        ])
      }
      return ctx.state === 'running' ? ctx : null
    } catch {
      return null
    } finally {
      window.clearTimeout(timer)
    }
  }

  function prepareMeter(el: HTMLAudioElement, ctx: AudioContext) {
    if (gain.current || ctx.state !== 'running' || new URL(el.src).origin !== location.origin) return
    const meter = ctx.createAnalyser()
    meter.fftSize = 1024
    meter.smoothingTimeConstant = 0.68
    const output = ctx.createGain()
    output.gain.value = 0
    meter.connect(output).connect(ctx.destination)
    try {
      ctx.createMediaElementSource(el).connect(meter)
      gain.current = output
      analyser.current = meter
    } catch {
      meter.disconnect()
      output.disconnect()
    }
  }

  function fadeIn(el: HTMLAudioElement, id: number) {
    const output = gain.current
    if (output) {
      const now = output.context.currentTime
      output.gain.cancelScheduledValues(now)
      output.gain.setValueAtTime(0, now)
      el.volume = 1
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
  }

  // 试听只接管自己压低的音量。暂停、关闭和换页都要撤销尚未结束的渐变。
  function clearDuck() {
    window.clearTimeout(duckTimer.current)
    cancelAnimationFrame(fade.current)
    duckedByPreview.current = false
    if (audio.current) audio.current.muted = false
  }

  function syncPreview() {
    const el = audio.current
    if (!el || !playingRef.current || userOff.current || el.paused) return
    if (!previews.current.size) {
      if (!duckedByPreview.current || quiet.current) return
      // 与原生淡入首帧同步，避免同帧切换试听时把上次压低的零音量当成用户静音。
      if (!gain.current && el.volume === 0) el.volume = 0.01
      clearDuck()
      fadeIn(el, playId.current)
      return
    }
    if (duckedByPreview.current || el.muted || el.volume === 0) return
    duckedByPreview.current = true
    cancelAnimationFrame(fade.current)
    const output = gain.current
    if (output) {
      const now = output.context.currentTime
      output.gain.cancelScheduledValues(now)
      output.gain.setValueAtTime(output.gain.value, now)
      output.gain.linearRampToValueAtTime(0, now + duckTime / 1000)
    } else {
      const start = performance.now()
      const initial = el.volume
      const ramp = (now: number) => {
        const t = Math.max(0, Math.min(1, (now - start) / duckTime))
        el.volume = initial * (1 - t)
        if (t < 1) fade.current = requestAnimationFrame(ramp)
      }
      fade.current = requestAnimationFrame(ramp)
    }
    duckTimer.current = window.setTimeout(() => {
      cancelAnimationFrame(fade.current)
      if (!output) el.volume = 0
      el.muted = true
    }, duckTime)
  }

  async function start(source: 'probe' | 'gesture' | 'manual' | 'native') {
    const el = audio.current
    if (!el) return
    const automatic = source === 'probe' || source === 'gesture'
    if (
      automatic &&
      (quiet.current ||
        isResumePath(location.pathname) ||
        firstGesture.current?.signal.aborted ||
        (pending.current !== null && !el.paused))
    )
      return
    if (source === 'manual') {
      firstGesture.current?.abort()
      setWaiting(false)
    }
    const id = ++playId.current
    pending.current = id
    cancelAnimationFrame(fade.current)
    try {
      if (source === 'manual' && (el.error || mediaFailed.current)) el.load()
      if (!gain.current) el.volume = 0.01
      // 在手势内发起播放和恢复请求；媒体真正开始播放且音频上下文可用，才接管输出。
      const playback = source === 'native' ? undefined : el.play()
      const context = source === 'probe' ? null : getContext()
      await playback
      if (id !== playId.current || el.paused || !el.isConnected) return
      const ctx = await (context ?? getContext())
      if (id !== playId.current || el.paused || !el.isConnected) return
      if (ctx) prepareMeter(el, ctx)
      if (gain.current && gain.current.context.state !== 'running') {
        el.pause()
        throw Error('音频上下文尚未恢复')
      }
      fadeIn(el, id)
      mediaFailed.current = false
      firstGesture.current?.abort()
      setWaiting(false)
      setMuted(el.muted)
      setPlayingState(true)
      if (source === 'manual') {
        userOff.current = false
        rememberOff(false)
      }
      if (previews.current.size) syncPreview()
    } catch (error) {
      if (id !== playId.current) return
      // 只有浏览器策略拒播可以等待下一次手势。坏链或解码失败由用户手动重试。
      if (automatic && !el.error && error instanceof DOMException && error.name === 'NotAllowedError') {
        setPlayingState(false)
        setWaiting(!quiet.current && !firstGesture.current?.signal.aborted)
        return
      }
      stopAutomaticPlayback()
      if (source === 'probe' || (error instanceof DOMException && error.name === 'AbortError')) return
      notify('音频暂时不可用', 'warning', '请检查音源后再试。')
    } finally {
      if (pending.current === id) pending.current = null
    }
  }

  function nativePlay(el: HTMLAudioElement) {
    // play 事件一般先于 play() Promise 到达，不能抢先展示播放成功。
    if (el.paused || pending.current !== null || playingRef.current) return
    if (userOff.current || quiet.current || mediaFailed.current) {
      pauseTrack()
      return
    }
    void start('native')
  }
  function pauseTrack() {
    // 让上一页未完成的 play() 和音量渐变一并失效。
    playId.current++
    pending.current = null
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
    userOff.current = true
    firstGesture.current?.abort()
    pauseTrack()
    rememberOff(true)
  }

  useEffect(() => {
    const first = new AbortController()
    const routes = new AbortController()
    firstGesture.current = first
    const viewport = matchMedia(expandedQuery)
    try {
      userOff.current = sessionStorage.getItem(offKey) === '1'
      if (userOff.current) first.abort()
    } catch {
      // 禁用存储时仍在本次访问内记住关闭状态。
    }

    function appearance(nextCompact: boolean) {
      setDefaultCompact(nextCompact)
      // 手动收起持续到访客再次主动展开，临时展开仅限当前页面与尺寸。
      setFolded((previous) => (previous === true ? true : null))
    }
    function sync(pathname: string) {
      const policy = audioOnEntry(pathname, !viewport.matches, first.signal.aborted, playingRef.current)
      quiet.current = policy.quiet
      if (policy.cancelStart) pauseTrack()
      if (policy.quiet) setSound(false)
      setWaiting(policy.waiting)
      appearance(policy.compact)
    }
    sync(location.pathname)

    // 有开场时等自然收幕再探测。点击或按键跳过时，只等待下一次真实交互。
    // 直达写作台时不在表单交互前抢先探播，仍允许普通区域手势播放和跨页续播。
    if (!quiet.current && !first.signal.aborted && !isStudioPath(location.pathname)) {
      const arrival = (window as Window & { kumomaArrival?: Promise<boolean> }).kumomaArrival
      if (!arrival) void start('probe')
      else
        void arrival.then((completed) => {
          if (completed && !first.signal.aborted) void start('probe')
        })
    }

    const routeOptions = { signal: routes.signal }
    function onPreview(event: Event) {
      const { id, active } = (event as CustomEvent<{ id: string; active: boolean }>).detail
      if (active) previews.current.add(id)
      else if (!previews.current.delete(id)) return
      syncPreview()
    }
    document.addEventListener('kumoma:preview-audio', onPreview, routeOptions)
    document.addEventListener(
      'astro:before-swap',
      (event) => {
        sync(event.to.pathname)
        previews.current.clear()
        syncPreview()
      },
      routeOptions,
    )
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
        if (event.persisted) sync(location.pathname)
      },
      routeOptions,
    )
    const resize = () =>
      appearance(audioPolicy(location.pathname, !viewport.matches, first.signal.aborted).compact)
    viewport.addEventListener('change', resize, routeOptions)
    window.addEventListener('resize', resize, routeOptions)

    let touch: { id: number; x: number; y: number } | null = null
    function activate(event: PointerEvent | KeyboardEvent) {
      if (quiet.current || playingRef.current) return
      if (
        event.target instanceof Element &&
        (leadsToResume(event.target) ||
          event.target.closest(
            '[data-music-control], .nav-toggle, .nav-caret-btn, .nav-dropdown, .search-trigger, .search-modal, input, textarea, select, label, [contenteditable], .cm-editor, form',
          ))
      )
        return
      if (event instanceof PointerEvent) {
        if (event.button !== 0 || !event.isPrimary) return
        if (event.pointerType === 'touch') {
          if (event.type === 'pointerdown') {
            touch = { id: event.pointerId, x: event.clientX, y: event.clientY }
            return
          }
          const origin = touch
          touch = null
          if (
            origin?.id !== event.pointerId ||
            Math.hypot(origin.x - event.clientX, origin.y - event.clientY) > 12
          )
            return
        } else if (event.type !== 'pointerdown') return
      }
      if (
        event instanceof KeyboardEvent &&
        (event.repeat ||
          event.isComposing ||
          event.ctrlKey ||
          event.metaKey ||
          event.altKey ||
          [
            'Shift',
            'Tab',
            'Escape',
            'ArrowUp',
            'ArrowDown',
            'ArrowLeft',
            'ArrowRight',
            'PageUp',
            'PageDown',
            'Home',
            'End',
          ].includes(event.key))
      )
        return
      void start('gesture')
    }
    const options = { capture: true, passive: true, signal: first.signal }
    document.addEventListener('pointerdown', activate, options)
    document.addEventListener('pointerup', activate, options)
    document.addEventListener(
      'pointercancel',
      () => {
        touch = null
      },
      options,
    )
    document.addEventListener('keydown', activate, options)
    return () => {
      routes.abort()
      first.abort()
      previews.current.clear()
      window.clearTimeout(duckTimer.current)
      playId.current++
      pending.current = null
      cancelAnimationFrame(fade.current)
      void synth.current?.close()
      synth.current = null
      analyser.current = null
      gain.current = null
    }
  }, [])

  useEffect(() => {
    if (!sound) return
    let active = true
    async function chime(e: MouseEvent) {
      if (
        !(e.target instanceof Element) ||
        leadsToResume(e.target) ||
        e.target.closest('[data-music-control]') ||
        !e.target.closest('button, a')
      )
        return
      const ctx = await getContext()
      if (!active || !ctx || ctx.state !== 'running') return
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
    return () => {
      active = false
      document.removeEventListener('click', chime)
    }
  }, [sound])

  useEffect(() => {
    const meter = analyser.current
    if (compact || dock || !playing || muted || !meter || !bars.current) return
    const sticks = [...bars.current.querySelectorAll('i')]
    const data = new Uint8Array(meter.frequencyBinCount)
    const lastLevels = sticks.map(() => '')
    let frame = 0,
      last = 0
    function tick(time: number) {
      frame = requestAnimationFrame(tick)
      if (time - last < 72) return
      last = time
      meter!.getByteFrequencyData(data)
      sticks.forEach((stick, i) => {
        const start = 3 + i * 3
        const peak = Math.max(data[start], data[start + 1], data[start + 2])
        const level = Math.max(0.14, peak / 255).toFixed(2)
        if (lastLevels[i] !== level) {
          lastLevels[i] = level
          stick.style.transform = `scaleY(${level})`
        }
      })
    }
    function stopMeter() {
      cancelAnimationFrame(frame)
      sticks.forEach((stick, i) => {
        lastLevels[i] = ''
        stick.style.removeProperty('transform')
      })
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
  }, [playing, muted, compact, dock])

  const label = playing ? '关闭音乐' : '开启音乐'
  const hint = waiting ? '点击任意处播放' : playing ? '正在播放' : '音乐已关闭'
  const stopDirectly = compact && playing
  const recordLabel = stopDirectly ? '关闭音乐' : compact ? '展开音乐控制' : '收起音乐控制'
  return (
    <div
      ref={capsule}
      className="audio-capsule"
      data-music-control=""
      data-playing={playing && !muted}
      data-compact={compact}
      data-adaptive={folded === null}
      role="group"
      aria-label="背景音乐"
    >
      <div className="capsule-body">
        <button
          className="record-button"
          type="button"
          aria-label={recordLabel}
          aria-expanded={stopDirectly ? undefined : !compact}
          onClick={() => {
            if (stopDirectly) return stop()
            if (compact) reveal()
            setFolded(!compact)
          }}
          title={compact ? recordLabel + ' · ' + hint : recordLabel}
        >
          <span className="record" aria-hidden="true" />
          {stopDirectly ? (
            <Pause size={12} fill="currentColor" aria-hidden="true" />
          ) : (
            <ChevronsRight size={12} aria-hidden="true" />
          )}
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
              onClick={() => (playing ? stop() : void start('manual'))}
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
              onClick={async () => {
                if (sound) setSound(false)
                else if (await getContext()) setSound(true)
                else notify('当前浏览器不支持按键音效', 'warning')
              }}
            >
              {sound ? <BellRing size={16} /> : <Bell size={16} />}
            </button>
          </div>
        </div>
      </div>
      <audio
        ref={audio}
        src={site.now.audio}
        preload="none"
        loop
        onPlay={(e) => nativePlay(e.currentTarget)}
        onError={(event) => {
          if (event.currentTarget.error) stopAutomaticPlayback()
        }}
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
