import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { mockGlobals, mount } from './helpers/components.mjs'
import { volumes } from '../src/lib/columns.ts'

const { default: Bookshelf } = await import('../src/components/blog/Bookshelf.tsx')

const read = (path) => readFileSync('src/' + path, 'utf8')
const motion = read('lib/motion.ts')
const footer = read('components/layout/Footer.astro')
const globalCss = read('styles/global.css')

test('P1 · 舞台请求低合成开销的透明 2D 位图，保留普通上下文兜底', () => {
  assert.ok(footer.includes("getContext('2d', { willReadFrequently: true, alpha: true })"))
  assert.ok(footer.includes("?? canvas.getContext('2d')"))
  assert.ok(!/button\.style\.(left|top)\s*=/.test(footer))
  assert.match(globalCss.match(/\.chibi-btn,\s*\.sq-btn\s*\{[^}]*\}/)[0], /transform:\s*translate3d\(/)
})

test('P1 · 气泡即时显隐，舞台及页脚空白均不触发全屏浮字', () => {
  const bubbles = globalCss.match(/\.chibi-bubble,\s*\.sq-bubble\s*\{[^}]*\}/)[0]
  assert.doesNotMatch(bubbles, /transition:[^;]*opacity/)
  const targets = motion.match(/const quietClickSelector\s*=\s*'([^']+)'/)[1].split(/,\s*/)
  assert.ok(targets.includes('.ginkgo-stage') && targets.includes('.footer'))
})

test('P2 · 长面板、表单和写作台不纳入鼠标追光，保留卡片光晕与倾斜', () => {
  const css = read('styles/interaction.css')
  for (const name of ['.blog-results', '.about-guestbook', '.paper-desk', '.studio *']) {
    assert.ok(css.includes(name) && motion.includes(name), name)
  }
  assert.doesNotMatch(css, /mask-image:[^;]*var\(--m[xy]\)/)
  assert.ok(css.includes('circle at var(--mx) var(--my)') && css.includes('perspective(900px)'))
})

test('P2 · 小卡片累计移动 2px 才更新，同位置换卡立即亮起', async (t) => {
  let writes = 0
  let draw
  let target
  class Card {
    isConnected = true
    dataset = {}
    classList = { contains: () => false }
    closest(selector) {
      return selector.includes('.panel') ? target : null
    }
    getBoundingClientRect() {
      return { left: 0, top: 0, width: 200, height: 120 }
    }
    style = {
      setProperty(key) {
        if (key === '--mx') writes++
      },
      removeProperty() {},
    }
  }
  const doc = Object.assign(new EventTarget(), {
    documentElement: { dataset: {} },
    querySelectorAll: () => [],
  })
  mockGlobals(t, {
    document: doc,
    Element: Card,
    window: new EventTarget(),
    location: new URL('https://example.test/'),
    matchMedia: () => Object.assign(new EventTarget(), { matches: true }),
    MutationObserver: class {
      observe() {}
    },
    requestAnimationFrame(fn) {
      draw = fn
      return 1
    },
    cancelAnimationFrame() {},
  })
  await import('../src/lib/motion.ts')
  function move(x, y) {
    const e = Object.assign(new Event('pointermove'), { clientX: x, clientY: y, pointerType: 'mouse' })
    Object.defineProperty(e, 'target', { value: target })
    doc.dispatchEvent(e)
    draw()
  }
  target = new Card()
  move(10, 10)
  move(11, 11)
  assert.equal(writes, 1)
  move(12, 10)
  assert.equal(writes, 2)
  target = new Card()
  move(12, 10)
  assert.equal(writes, 3)
})

test('P2 · 仅窗光静止，两座星盘、11 片银杏与 18 颗光尘保持原动画', () => {
  const particles = read('components/layout/AmbientParticles.astro')
  const hud = read('components/layout/MarginHud.astro')
  assert.ok(!particles.includes('ray-breathe'))
  assert.equal(particles.match(/shape: '(fan|cleft)'/g).length, 11)
  assert.deepEqual(
    [...particles.matchAll(/Array.from\(\{ length: (\d+) \}/g)].map((m) => +m[1]),
    [10, 8],
  )
  for (const name of ['ginkgo-flutter', 'mote-rise'])
    assert.match(particles, new RegExp('animation: ' + name + '[^;]*infinite'))
  assert.ok(
    hud.includes('animation: orbit 45s linear infinite') && hud.includes('animation-direction: reverse'),
  )
})

function bookcase() {
  const books = volumes(Array.from({ length: 9 }, (_, i) => ({ category: '专栏' + i })))
  const shelf = mount(() => Bookshelf({ books, category: '', select() {} }))
  return {
    rest: () => shelf.find((n) => n.props.id === 'shelf-rest'),
    toggle: () => shelf.find((n) => n.props['aria-controls'] === 'shelf-rest').onClick(),
  }
}

test('P3 · 冷访问折叠，用户展开或收起后重挂载原样恢复，恢复不重播动画', (t) => {
  const values = new Map()
  mockGlobals(t, {
    sessionStorage: { getItem: (k) => values.get(k) ?? null, setItem: (k, v) => values.set(k, v) },
  })
  const shelf = bookcase()
  assert.equal(shelf.rest()['data-expanded'], false)
  assert.equal(values.size, 0)
  shelf.toggle()
  assert.equal(values.get('kumoma-shelf-expanded'), '1')
  const back = bookcase()
  assert.equal(back.rest()['data-expanded'], true)
  assert.equal(back.rest().style?.transition, 'none')
  back.toggle()
  assert.equal(values.get('kumoma-shelf-expanded'), '0')
  assert.equal(bookcase().rest()['data-expanded'], false)
})

test('P3 · 存储不可用或读写抛错时仍可在当前页面展开和收起', (t) => {
  const deny = () => {
    throw Error('storage blocked')
  }
  for (const sessionStorage of [undefined, { getItem: deny, setItem: deny }]) {
    mockGlobals(t, { sessionStorage })
    const shelf = bookcase()
    assert.equal(shelf.rest()['data-expanded'], false)
    shelf.toggle()
    assert.equal(shelf.rest()['data-expanded'], true)
    shelf.toggle()
    assert.equal(shelf.rest()['data-expanded'], false)
  }
})
