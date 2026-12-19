// 委托指针事件，使筛选后新出现的卡片也能立即响应。
const enabled = matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)')
let panel: HTMLElement | null = null
let tile: HTMLElement | null = null
let sample: PointerEvent | undefined
let frame = 0

function reset(el: HTMLElement | null) {
  if (!el) return
  delete el.dataset.lit
  for (const key of ['--mx', '--my', '--rx', '--ry', '--px', '--py', '--shine'])
    el.style.removeProperty(key)
}

function clear() {
  cancelAnimationFrame(frame)
  frame = 0
  sample = undefined
  reset(panel)
  if (tile !== panel) reset(tile)
  panel = tile = null
}

function point(el: HTMLElement, e: PointerEvent) {
  const rect = el.getBoundingClientRect()
  const x = e.clientX - rect.left
  const y = e.clientY - rect.top
  const nx = Math.max(-1, Math.min(1, (2 * x) / rect.width - 1))
  const ny = Math.max(-1, Math.min(1, (2 * y) / rect.height - 1))
  el.dataset.lit = ''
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
  if (!e || !(e.target instanceof Element) || !e.target.isConnected || e.target.closest('dialog'))
    return clear()
  const surface = e.target.closest<HTMLElement>('.panel:not(.article,.toc)')
  const card = e.target.closest<HTMLElement>('[data-tilt]')
  if (panel !== surface) reset(panel)
  if (tile !== card && tile !== panel) reset(tile)
  panel = surface
  tile = card
  if (panel) point(panel, e)
  if (tile && tile !== panel) point(tile, e)
}

function move(e: PointerEvent) {
  if (e.pointerType !== 'mouse') return
  sample = e
  if (!frame) frame = requestAnimationFrame(draw)
}

function bindPointer() {
  clear()
  document.removeEventListener('pointermove', move)
  if (enabled.matches) document.addEventListener('pointermove', move, { passive: true })
}
bindPointer()
enabled.addEventListener('change', bindPointer)
document.addEventListener('astro:before-swap', clear)
document.addEventListener('pointerleave', clear)
document.addEventListener('pointercancel', clear)
window.addEventListener('blur', clear)
window.addEventListener('scroll', clear, { passive: true })
