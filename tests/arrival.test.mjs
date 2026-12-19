import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { runInNewContext } from 'node:vm'

const layout = await readFile('src/layouts/BaseLayout.astro', 'utf8')
const component = await readFile('src/components/layout/ArrivalVeil.astro', 'utf8')
const styles = await readFile('src/styles/arrival.css', 'utf8')
const inline = (text) => text.match(/<script is:inline>([\s\S]*?)<\/script>/)[1]

// 直接执行同步脚本。用可推进的时钟模拟浏览器没有派发 animationend 的场景。
function visit(path, { particlesOff = false, storage = new Map() } = {}) {
  const location = new URL(path, 'https://kumoma.test')
  const window = new EventTarget()
  const document = new EventTarget()
  const root = { dataset: {} }
  document.documentElement = root
  const timers = new Map()
  let veil, template
  window.setTimeout = (fn, ms) => {
    const id = Symbol()
    timers.set(id, { fn, ms })
    return id
  }
  const history = {
    state: { index: 1 },
    replaceState(state, _, url) {
      assert.equal(state, history.state)
      location.href = url.href
    },
  }
  const context = {
    window,
    document,
    location,
    history,
    URL,
    URLSearchParams,
    AbortController,
    clearTimeout: (id) => timers.delete(id),
    localStorage: { getItem: (key) => (key === 'kumoma-particles' && particlesOff ? 'off' : null) },
    sessionStorage: storage && {
      getItem: (key) => storage.get(key),
      setItem: (key, value) => storage.set(key, value),
    },
  }
  document.getElementById = (id) => (id === 'arrival-template' ? template : null)
  document.querySelector = (selector) =>
    selector === '#main[data-view-path="/"]' && location.pathname === '/'
  document.body = {
    prepend(node) {
      template = node
    },
  }
  function createTemplate(pathname) {
    if (pathname !== '/') return null
    const button = new EventTarget()
    button.contains = () => true
    button.remove = () => {
      veil = null
    }
    return {
      content: { firstElementChild: button },
      replaceWith(node) {
        veil = node
        template = null
      },
      remove() {
        template = null
      },
    }
  }
  runInNewContext(inline(layout), context)
  const initial = root.dataset.arrival
  template = createTemplate(location.pathname)
  runInNewContext(inline(component), context)
  return {
    window,
    location,
    initial,
    storage,
    get veil() {
      return veil
    },
    get state() {
      return root.dataset.arrival
    },
    finished() {
      assert.ok(!template && !veil)
      assert.ok(!('arrival' in root.dataset))
      assert.equal(timers.size, 0)
    },
    expire() {
      const first = [...timers.values()].sort((a, b) => a.ms - b.ms)[0]
      first.fn()
      return first.ms
    },
    navigate(path, viewTransition) {
      const to = new URL(path, location)
      const next = { dataset: {} }
      const incoming = createTemplate(to.pathname)
      const swap = () => {
        root.dataset = next.dataset
        template = incoming
      }
      const event = Object.assign(new Event('astro:before-swap'), {
        newDocument: {
          documentElement: next,
          getElementById: (id) => (id === 'arrival-template' ? incoming : null),
        },
        viewTransition,
        to,
        swap,
      })
      document.dispatchEvent(event)
      event.swap()
      location.href = to.href
      document.dispatchEvent(new Event('astro:after-swap'))
      return { keptBody: event.swap !== swap }
    },
  }
}

test('直达简历、文章、作品、写作台等内页不占用首页首次机会，重放也不例外', () => {
  for (const path of ['/resume/', '/blog/rust-2c4g/', '/works/xiaohutao/', '/studio/', '/about/']) {
    const page = visit(path + '?replay=1')
    assert.equal(page.initial, undefined)
    assert.equal(page.storage.size, 0)
    page.finished()
    assert.equal(page.navigate('/').keptBody, false)
    assert.ok(page.veil)
    page.navigate('/resume/')
    page.finished()
    page.navigate('/')
    page.finished()
  }
})

test('首次站内进入首页只取消该次默认过渡，正确处理浏览器的 AbortError', () => {
  const page = visit('/resume/')
  const { promise, reject } = Promise.withResolvers()
  let skipped = 0
  const transition = {
    ready: promise,
    skipTransition() {
      skipped++
      reject(new DOMException('Transition was skipped', 'AbortError'))
    },
  }
  page.navigate('/', transition)
  assert.equal(skipped, 1)
  page.navigate('/resume/', transition)
  page.navigate('/', transition)
  assert.equal(skipped, 1)
  page.finished()
})

test('首页在 head 同步标记，正常结束后同会话刷新不重播，replay=1 只使用一次', () => {
  const page = visit('/')
  assert.equal(page.initial, 'yes')
  assert.equal(page.storage.get('kumoma-arrival'), '1')
  page.veil.dispatchEvent(new Event('animationend'))
  page.finished()
  visit('/', { storage: page.storage }).finished()
  page.navigate('/?replay=0')
  page.finished()
  const replay = page.navigate('/?other=1&replay=1#main')
  assert.ok(replay.keptBody)
  assert.ok(page.veil)
  assert.equal(page.location.search + page.location.hash, '?other=1#main')
  page.window.dispatchEvent(new Event('pagehide'))
  page.finished()
})

test('站内主动关闭动效时跳过自动开场，但允许显式 replay=1 重温', () => {
  const quiet = visit('/', { particlesOff: true })
  assert.equal(quiet.initial, undefined)
  quiet.finished()
  assert.equal(quiet.storage.size, 0)
  const replay = visit('/?replay=1', { particlesOff: true })
  assert.equal(replay.initial, 'yes')
  assert.ok(replay.veil)
  replay.expire()
  replay.finished()
})

test('会话存储被禁用时只接受显式重放', () => {
  visit('/', { storage: null }).finished()
  const page = visit('/?replay=1', { storage: null })
  assert.ok(page.veil)
  page.expire()
  page.finished()
})

test('点击与 Esc 都阻止事件穿透，不唤醒播放器，180ms 内释放且移除监听', () => {
  for (const click of [true, false]) {
    const page = visit('/')
    let activation = 0
    page.window.addEventListener('pointerdown', () => activation++)
    if (click) page.window.dispatchEvent(new Event('pointerdown'))
    const target = click ? page.veil : page.window
    const type = click ? 'click' : 'keydown'
    target.addEventListener(type, () => activation++)
    const event = () => Object.assign(new Event(type, { cancelable: true }), { key: 'Escape' })
    assert.equal(target.dispatchEvent(event()), false)
    assert.equal(activation, 0)
    assert.equal(page.state, 'skip')
    assert.ok(page.expire() <= 180)
    page.finished()
    assert.equal(target.dispatchEvent(event()), true)
    assert.equal(activation, 1)
  }
})

test('主动画时长为 0.95 秒，无黑屏空档，丢失结束事件时定时器仍清理 DOM', () => {
  const page = visit('/')
  const deadline = page.expire()
  assert.ok(deadline >= 950 && deadline <= 1000)
  page.finished()
  assert.match(styles, /animation:\s*arrival-dissolve\s+950ms\b/)
  assert.match(styles, /100%\s*\{[^}]*visibility:\s*hidden;[^}]*pointer-events:\s*none;/)
  assert.match(component, /<button\b[^>]*data-music-control/)
})
