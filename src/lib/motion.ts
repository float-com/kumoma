// 委托指针高光、卡片滚动轻浮入场、顶部晨光路由进度线、克制金环与唯美点击浮字反馈。
const enabled = matchMedia('(hover: hover) and (pointer: fine)')
const revealSelector =
  '.bento > .panel:not(.hero), .bento > astro-island > .panel, .gallery > .panel, .detail > .panel, .resume-section, .about-grid .panel, .timeline li'
const surfaceSelector =
  '.panel:not(.article, .toc, .blog-results, .about-guestbook, .paper-desk, .guest-discussion, .detail-body, .development-log, .studio, .studio *)'
const tapSelector = '.btn, .topbar nav a, .more, .desk-tabs button, .mode-tabs button'
const quietClickSelector =
  'form, input, textarea, select, label, button, a, [role="button"], summary, [contenteditable], .cm-editor, .dialogue, .article, .prose, pre, code, dialog, canvas, .audio-capsule, .ginkgo-stage, .footer'

// 温润真诚、微带诗意的祝愿短词，不堆砌辞藻。
const clickWords = [
  '平安喜乐',
  '万事胜意',
  '岁岁常安',
  '顺遂无忧',
  '清风拂面',
  '日日是好日',
  '所愿皆成',
  '心怀暖阳',
  '自在如风',
  '前路生花',
  '喜乐常伴',
  '安暖相伴',
  '诸事顺遂',
  '细水长流',
  '慢品人间',
  '星河长明',
  '云开见月',
  '茶暖心安',
  '不负韶华',
  '常乐长安',
]
const wordTones = ['gold', 'amber', 'sage', 'vermilion'] as const

let panel: HTMLElement | null = null
let tile: HTMLElement | null = null
let sample: PointerEvent | undefined
let lastX = 0
let lastY = 0
let frame = 0
let revealObserver: IntersectionObserver | null = null
let beamTimer = 0
let downPos: { id: number; x: number; y: number } | null = null
let lastWordAt = 0
let wordCursor = Math.floor(Math.random() * clickWords.length)

function particlesOn() {
  return document.documentElement.dataset.particles !== 'off'
}

function reset(el: HTMLElement | null) {
  if (!el) return
  delete el.dataset.lit
  for (const key of ['--mx', '--my', '--rx', '--ry', '--px', '--py', '--shine']) el.style.removeProperty(key)
}

function clear() {
  downPos = null
  cancelAnimationFrame(frame)
  frame = 0
  sample = undefined
  reset(panel)
  if (tile !== panel) reset(tile)
  panel = tile = null
}

function point(el: HTMLElement, e: PointerEvent) {
  const rect = el.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return reset(el)
  const x = e.clientX - rect.left
  const y = e.clientY - rect.top
  const nx = Math.max(-1, Math.min(1, (2 * x) / rect.width - 1))
  const ny = Math.max(-1, Math.min(1, (2 * y) / rect.height - 1))
  if (el.dataset.lit === undefined) el.dataset.lit = ''
  el.style.setProperty('--mx', x.toFixed(1) + 'px')
  el.style.setProperty('--my', y.toFixed(1) + 'px')
  if (el === tile) {
    el.style.setProperty('--rx', (-ny * 3.5).toFixed(2) + 'deg')
    el.style.setProperty('--ry', (nx * 3.5).toFixed(2) + 'deg')
    el.style.setProperty('--shine', (50 + nx * 42).toFixed(2) + '%')
  }
  if (el.classList.contains('hero')) {
    el.style.setProperty('--px', (nx * 7).toFixed(2) + 'px')
    el.style.setProperty('--py', (ny * 4).toFixed(2) + 'px')
  }
}

function draw() {
  frame = 0
  const e = sample
  if (
    !particlesOn() ||
    !e ||
    !(e.target instanceof Element) ||
    !e.target.isConnected ||
    e.target.closest('dialog')
  )
    return clear()
  const surface = e.target.closest<HTMLElement>(surfaceSelector)
  const card = e.target.closest<HTMLElement>('[data-tilt]')
  if (panel === surface && tile === card && (e.clientX - lastX) ** 2 + (e.clientY - lastY) ** 2 < 4) return
  lastX = e.clientX
  lastY = e.clientY
  if (panel !== surface) reset(panel)
  if (tile !== card && tile !== panel) reset(tile)
  panel = surface
  tile = card
  if (panel) point(panel, e)
  if (tile && tile !== panel) point(tile, e)
}

function move(e: PointerEvent) {
  if (!particlesOn() || e.pointerType !== 'mouse') return
  sample = e
  if (!frame) frame = requestAnimationFrame(draw)
}

function bindPointer() {
  clear()
  document.removeEventListener('pointermove', move)
  if (enabled.matches && particlesOn()) document.addEventListener('pointermove', move, { passive: true })
}

function markShown(el: HTMLElement, delayMs: number) {
  el.style.setProperty('--reveal-delay', `${delayMs}ms`)
  el.dataset.reveal = 'shown'
  const settle = (event?: AnimationEvent) => {
    if (event && (event.target !== el || event.animationName !== 'card-glide-up')) return
    el.removeEventListener('animationend', settle)
    clearTimeout(timer)
    if (el.dataset.reveal === 'shown') el.dataset.reveal = 'done'
    el.style.removeProperty('--reveal-delay')
  }
  const timer = window.setTimeout(settle, 650 + delayMs)
  el.addEventListener('animationend', settle)
}

// 仅对初载时位于视口折线以下的卡片启用柔和浮现，保证首屏 0 延迟、0 闪烁，并幂等兼容多次 page-load。
function setupReveal() {
  revealObserver?.disconnect()
  revealObserver = null
  const nodes = [...document.querySelectorAll<HTMLElement>(revealSelector)]
  if (!particlesOn() || typeof IntersectionObserver === 'undefined') {
    for (const el of nodes) {
      if (el.dataset.reveal === 'pending') delete el.dataset.reveal
    }
    return
  }
  const thresholdY = window.innerHeight * 0.96
  const targets: HTMLElement[] = []
  for (const el of nodes) {
    if (el.closest('astro-island')) continue
    if (el.dataset.reveal === 'shown' || el.dataset.reveal === 'done') continue
    const rect = el.getBoundingClientRect()
    if (rect.height <= 0) continue
    if (rect.top > thresholdY) {
      targets.push(el)
    } else if (el.dataset.reveal === 'pending') {
      markShown(el, 0)
    }
  }
  if (!targets.length) return
  revealObserver = new IntersectionObserver(
    (entries) => {
      let batch = 0
      for (const entry of entries) {
        if (!entry.isIntersecting) continue
        const el = entry.target as HTMLElement
        markShown(el, Math.min(batch++, 4) * 45)
        revealObserver?.unobserve(el)
      }
    },
    { rootMargin: '0px 0px 24px 0px', threshold: 0.01 },
  )
  for (const el of targets) {
    el.dataset.reveal = 'pending'
    revealObserver.observe(el)
  }
}

let beamSignal: AbortSignal | undefined
let beamFrom = ''
function startBeam(event: DocumentEventMap['astro:before-preparation']) {
  const { signal, from, to } = event
  if (signal.aborted) return
  if (
    !particlesOn() ||
    event.defaultPrevented ||
    (to.pathname === from.pathname && to.search === from.search && to.hash !== from.hash)
  ) {
    finishBeam()
    return
  }
  const beam = document.querySelector<HTMLElement>('.route-beam')
  if (!beam) return
  clearTimeout(beamTimer)
  delete beam.dataset.state
  void beam.offsetWidth
  beam.dataset.state = 'loading'
  beamSignal = signal
  beamFrom = from.href
  const finish = () => finishBeam(signal)
  signal.addEventListener('abort', finish, { once: true })
  // Astro 的加载器也可能在异步取回页面后才取消导航（例如响应并非 HTML）。
  const load = event.loader
  event.loader = async () => {
    try {
      await load()
    } catch (error) {
      finish()
      throw error
    }
    if (event.defaultPrevented || signal.aborted) finish()
  }
  // 后注册的监听器仍可取消准备。请求卡住或没有后续换页事件也要退场。
  queueMicrotask(() => {
    if (event.defaultPrevented) finish()
  })
  beamTimer = window.setTimeout(finish, 8000)
}

function finishBeam(signal = beamSignal) {
  if (!signal || signal !== beamSignal) return
  beamSignal = undefined
  beamFrom = ''
  clearTimeout(beamTimer)
  const beam = document.querySelector<HTMLElement>('.route-beam')
  if (!beam || !beam.dataset.state) return
  beam.dataset.state = 'done'
  beamTimer = window.setTimeout(() => {
    if (beam.dataset.state === 'done') delete beam.dataset.state
  }, 420)
}

function allowWord(e: PointerEvent) {
  return (
    e.button === 0 &&
    e.isPrimary &&
    particlesOn() &&
    !/^\/(?:studio|resume)(?:\/|$)/.test(location.pathname) &&
    e.target instanceof Element &&
    !e.target.closest(quietClickSelector + ', .resume-sheet') &&
    !window.getSelection()?.toString().trim()
  )
}

function spawnGlint(e: PointerEvent) {
  downPos = allowWord(e) ? { id: e.pointerId, x: e.clientX, y: e.clientY } : null
  if (!particlesOn() || e.button !== 0 || !(e.target instanceof Element)) return
  if (e.target.closest('#arrival-veil, .cm-editor')) return
  if (!e.target.closest(tapSelector)) return
  const ring = document.createElement('span')
  ring.className = 'tap-glint'
  ring.style.left = `${e.clientX}px`
  ring.style.top = `${e.clientY}px`
  ring.addEventListener('animationend', () => ring.remove(), { once: true })
  document.body.append(ring)
  window.setTimeout(() => ring.remove(), 500)
}

function spawnClickWord(e: PointerEvent) {
  const origin = downPos
  downPos = null
  if (!origin || origin.id !== e.pointerId || !allowWord(e)) return
  if (Math.hypot(e.clientX - origin.x, e.clientY - origin.y) > 8) return
  const now = performance.now()
  if (now - lastWordAt < 180) return
  lastWordAt = now

  const idx = wordCursor++ % clickWords.length
  // 给最长的五字祝福、48px 上浮和两颗星屑留出边距。
  const x = Math.max(50, Math.min(e.clientX, document.documentElement.clientWidth - 50))
  const y = Math.max(62, Math.min(e.clientY, innerHeight - 12))
  const word = document.createElement('span')
  word.className = `click-word tone-${wordTones[idx % wordTones.length]}`
  word.textContent = clickWords[idx]
  word.style.left = `${x}px`
  word.style.top = `${y}px`
  word.style.setProperty('--tilt', `${((idx % 5) - 2) * 1.4}deg`)
  word.addEventListener('animationend', () => word.remove(), { once: true })
  document.body.append(word)
  window.setTimeout(() => word.remove(), 1050)

  // 2 颗极轻暖金星屑伴随短词散开
  for (const [dx, dy] of [
    [-16, -18],
    [18, -14],
  ]) {
    const dot = document.createElement('span')
    dot.className = 'click-dot'
    dot.style.left = `${x}px`
    dot.style.top = `${y}px`
    dot.style.setProperty('--dx', `${dx}px`)
    dot.style.setProperty('--dy', `${dy}px`)
    dot.addEventListener('animationend', () => dot.remove(), { once: true })
    document.body.append(dot)
    window.setTimeout(() => dot.remove(), 620)
  }
}

function syncVisibility() {
  if (document.hidden) document.documentElement.dataset.tabHidden = 'true'
  else delete document.documentElement.dataset.tabHidden
}

bindPointer()
setupReveal()
syncVisibility()
enabled.addEventListener('change', bindPointer)
new MutationObserver(() => {
  bindPointer()
  if (!particlesOn()) finishBeam()
  setupReveal()
}).observe(document.documentElement, { attributes: true, attributeFilter: ['data-particles'] })
document.addEventListener('visibilitychange', syncVisibility)
document.addEventListener('pointerdown', spawnGlint, { passive: true })
document.addEventListener('dragstart', () => {
  downPos = null
})
document.addEventListener('pointerup', spawnClickWord, { passive: true })
document.addEventListener('astro:before-preparation', startBeam)
document.addEventListener('kumoma:route-cancel', () => finishBeam())
window.addEventListener('pagehide', () => finishBeam())
window.addEventListener('hashchange', (event) => {
  if (event.oldURL === beamFrom && event.newURL === location.href) finishBeam()
})
document.addEventListener('astro:before-swap', (event) => {
  // before-swap 携带当前导航的 signal。page-load 没有身份，旧页面的迟到事件不能结束新导航。
  finishBeam(event.signal)
  clear()
  revealObserver?.disconnect()
})
document.addEventListener('astro:page-load', setupReveal)
document.addEventListener('pointerleave', clear)
document.addEventListener('pointercancel', clear)
window.addEventListener('blur', clear)
window.addEventListener('scroll', clear, { passive: true })
