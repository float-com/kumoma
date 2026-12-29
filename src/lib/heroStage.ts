type Network = EventTarget & { saveData?: boolean; effectiveType?: string }

function waitVideoFrame(video: HTMLVideoElement, cb: () => void) {
  if (typeof video.requestVideoFrameCallback === 'function') {
    const id = video.requestVideoFrameCallback(cb)
    return () => video.cancelVideoFrameCallback?.(id)
  }
  // 老内核保留海报至 playing 之后的绘制机会，不能靠固定超时猜测解码完成。
  if (typeof window.requestAnimationFrame === 'function') {
    const id = window.requestAnimationFrame(() => {
      if (video.readyState >= 2) cb()
    })
    return () => window.cancelAnimationFrame(id)
  }
  if (video.readyState >= 2) cb()
}

// 两个镜头共用一个播放许可。单轨原生循环配合离线烘焙无缝视频，避免双解码与硬件 MPO 叠加层切换引发黑屏闪烁。
export function mountStage(hero: HTMLElement, signal: AbortSignal) {
  const root = document.documentElement
  const connection = (navigator as Navigator & { connection?: Network }).connection
  let visible = !('IntersectionObserver' in window)
  const layers = Array.from(hero.querySelectorAll<HTMLElement>('[data-scene]'), (layer) => {
    const video = layer.querySelector('video')!
    const poster = layer.querySelector('img')!
    video.muted = true
    let failed = false
    let playing = false
    let request = 0
    let cancelFrame: (() => void) | undefined

    function present() {
      if (signal.aborted || layer.dataset.scene !== (root.dataset.theme || 'light')) return
      for (const other of layers) other.layer.toggleAttribute('data-current', other.layer === layer)
    }
    function showPoster() {
      if (poster.naturalWidth) present()
      else if (poster.hasAttribute('src') && !poster.hasAttribute('data-fallback')) {
        poster.setAttribute('data-fallback', '')
        poster.src = hero.dataset.fallback!
      }
    }
    poster.addEventListener('load', showPoster, { signal })
    poster.addEventListener('error', showPoster, { signal })

    function stop(reset: boolean) {
      // 先露出下方海报，再让解码器休眠。离屏暂停保留 src 与原进度。
      layer.removeAttribute('data-playing')
      cancelFrame?.()
      cancelFrame = undefined
      if (playing) {
        request++
        playing = false
        video.pause()
      }
      if (reset && video.hasAttribute('src')) {
        // 释放下载和解码资源，load() 重置时间并恢复原生 poster。
        video.removeAttribute('src')
        video.load()
      }
    }
    function fallback() {
      if (!video.hasAttribute('src')) return
      failed = true
      stop(true)
    }
    video.addEventListener('error', fallback, { signal })
    video.addEventListener(
      'playing',
      () => {
        if (!playing || video.paused || layer.hasAttribute('data-playing')) return
        const id = request
        // 等首帧真正上屏后再露出视频，避免首帧未解码瞬间的黑闪。
        cancelFrame?.()
        cancelFrame = waitVideoFrame(video, () => {
          if (id !== request || !playing || video.paused || signal.aborted) return
          cancelFrame = undefined
          layer.setAttribute('data-playing', '')
          present()
        })
      },
      { signal },
    )
    function start() {
      if (failed || playing) return
      playing = true
      const id = ++request
      if (!video.hasAttribute('src')) video.src = video.dataset.src!
      video.play().catch(() => {
        // 快速切页、切主题会取消上一次 play，不能误伤新请求。
        if (id === request) fallback()
      })
    }
    function select(active: boolean, motion: boolean, ready: boolean) {
      if (active) {
        if (!poster.hasAttribute('src')) poster.src = video.dataset.poster!
        if (!video.hasAttribute('poster')) video.poster = video.dataset.poster!
        if (poster.complete) showPoster()
      }
      if (active && motion && ready) start()
      else stop(!active || !motion)
    }
    return { layer, select, stop }
  })

  const sync = () => {
    if (signal.aborted) return
    const { theme = 'light', particles, arrival } = root.dataset
    const slow = connection?.effectiveType === 'slow-2g' || connection?.effectiveType === '2g'
    const motion = particles !== 'off' && !connection?.saveData && !slow
    const ready = document.readyState === 'complete' && visible && !document.hidden && !arrival
    for (const { layer, select } of layers) select(layer.dataset.scene === theme, motion, ready)
  }
  const attributes = new MutationObserver(sync)
  attributes.observe(root, {
    attributes: true,
    attributeFilter: ['data-theme', 'data-particles', 'data-arrival'],
  })
  const observer = visible
    ? null
    : new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting
        sync()
      })
  observer?.observe(hero)
  // 首次加载先让首屏海报和字体完成，站内换页沿用已就绪的文档。
  if (document.readyState !== 'complete') window.addEventListener('load', sync, { once: true, signal })
  connection?.addEventListener?.('change', sync, { signal })
  document.addEventListener('visibilitychange', sync, { signal })
  signal.addEventListener(
    'abort',
    () => {
      observer?.disconnect()
      attributes.disconnect()
      for (const { stop } of layers) stop(true)
    },
    { once: true },
  )
  sync()
}
