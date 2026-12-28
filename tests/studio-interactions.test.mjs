import test from 'node:test'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import assert from 'node:assert/strict'
import { bindBackdrop } from '../src/lib/backdrop.ts'
import { guardStudio } from '../src/lib/studioGuard.ts'

function fire(node, type, props = {}) {
  const event = new Event(type, { cancelable: true })
  for (const [name, value] of Object.entries(props)) Object.defineProperty(event, name, { value, writable: true })
  node.dispatchEvent(event)
  return event
}

test('弹窗仅在主指针从遮罩按下、在同一遮罩完成点击时关闭', () => {
  const dialog = new EventTarget()
  const controller = new AbortController()
  let closed = 0
  bindBackdrop(dialog, () => closed++, controller.signal)
  const pointer = { pointerId: 7, isPrimary: true, button: 0 }
  for (const overrides of [{ target: {} }, { isPrimary: false }, { button: 2 }, { pointerId: 9 }]) {
    fire(dialog, 'pointerdown', { ...pointer, ...overrides })
    fire(dialog, 'pointerup', pointer)
    fire(dialog, 'click', pointer)
  }
  fire(dialog, 'pointerdown', pointer)
  fire(dialog, 'pointercancel', pointer)
  fire(dialog, 'click', pointer)
  assert.equal(closed, 0)
  fire(dialog, 'pointerdown', pointer)
  fire(dialog, 'pointerup', pointer)
  fire(dialog, 'click', pointer)
  assert.equal(closed, 1)
  controller.abort()
  fire(dialog, 'pointerdown', pointer)
  fire(dialog, 'click', pointer)
  assert.equal(closed, 1)
})

test('拒绝站内导航时在 Astro 路由前终止，只确认一次，保留刷新保护及快照', (t) => {
  const win = new EventTarget()
  const doc = new EventTarget()
  const here = new URL('https://test.invalid/studio/')
  let canceled = 0
  let discarded = 0
  let confirmed = 0
  let accept = false
  let delta
  class Link {
    href = '/about/'
    closest() {
      return this
    }
    hasAttribute() {
      return false
    }
  }
  const env = {
    window: win,
    document: doc,
    location: here,
    Element: Link,
    history: {
      state: { index: 3 },
      go: (n) => {
        delta = n
      },
    },
    confirm: () => {
      confirmed++
      return accept
    },
  }
  for (const [key, value] of Object.entries(env)) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { value, configurable: true })
    t.after(() => (old ? Object.defineProperty(globalThis, key, old) : delete globalThis[key]))
  }
  doc.addEventListener('kumoma:route-cancel', () => canceled++)
  doc.addEventListener('kumoma:discard-draft', () => discarded++)
  // 浏览器对直接发给 window 的 popstate 按注册顺序执行。模拟先装路由，再挂载 React。
  const layout = readFileSync('src/layouts/BaseLayout.astro', 'utf8')
  const script = layout.split('<ClientRouter />')[0].match(/<script is:inline>([\s\S]*?)<\/script>/)[1]
  doc.documentElement = { dataset: {} }
  runInNewContext(script, { ...env, Event })
  let routed = 0
  win.addEventListener('popstate', () => routed++)
  const stop = guardStudio()
  const click = () => fire(win, 'click', { button: 0, target: new Link() })
  assert.equal(click().defaultPrevented, true)
  assert.equal(confirmed, 1)
  assert.equal(canceled, 1)
  assert.equal(discarded, 0)
  assert.equal(fire(win, 'beforeunload').defaultPrevented, true)
  here.pathname = '/about/'
  history.state.index = 2
  fire(win, 'popstate', { state: history.state })
  assert.equal(delta, 1)
  here.pathname = '/studio/'
  history.state.index = 3
  fire(win, 'popstate', { state: history.state })
  assert.equal(routed, 0)
  assert.equal(confirmed, 2)
  accept = true
  // 目标返回非 HTML 时，Astro 的 loader 会取消本次准备，浏览器回退导航也可能被取消。
  assert.equal(click().defaultPrevented, false)
  const failed = new AbortController()
  const preparation = fire(doc, 'astro:before-preparation', {
    to: new URL('/about/', here),
    signal: failed.signal,
  })
  preparation.preventDefault()
  assert.equal(fire(win, 'beforeunload').defaultPrevented, true)
  fire(doc, 'astro:before-swap', {
    newDocument: doc,
    to: new URL('/other/', here),
    signal: new AbortController().signal,
  })
  assert.equal(discarded, 0)
  for (const interrupted of [true, false]) {
    assert.equal(click().defaultPrevented, false)
    const abort = new AbortController()
    fire(doc, 'astro:before-preparation', { to: new URL('/about/', here), signal: abort.signal })
    if (interrupted) abort.abort()
    fire(doc, 'astro:before-swap', { newDocument: doc, to: new URL('/about/', here), signal: abort.signal })
    assert.equal(discarded, interrupted ? 0 : 1)
  }
  stop()
  fire(win, 'popstate')
  assert.equal(routed, 1)
  assert.equal(fire(win, 'beforeunload').defaultPrevented, false)
})

test('空白画布同样冻结，加载取消、错误、导航中止、成功换页均解除，旧请求不干扰新导航', async (t) => {
  const doc = new EventTarget()
  const here = new URL('https://test.invalid/studio/')
  const env = { window: new EventTarget(), document: doc, location: here, history: { state: { index: 1 } } }
  for (const [key, value] of Object.entries(env)) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { value, configurable: true })
    t.after(() => (old ? Object.defineProperty(globalThis, key, old) : delete globalThis[key]))
  }
  let frozen = false
  let discarded = 0
  doc.addEventListener('kumoma:discard-draft', () => discarded++)
  const stop = guardStudio(() => false, (state) => { frozen = state })
  const prepare = (loader = async () => {}) => {
    const controller = new AbortController()
    const event = fire(doc, 'astro:before-preparation', {
      to: new URL('/about/', here),
      signal: controller.signal,
      loader,
    })
    assert.equal(frozen, true)
    return { event, controller }
  }
  assert.equal(fire(window, 'beforeunload').defaultPrevented, false)
  prepare().controller.abort()
  assert.equal(frozen, false)
  prepare().event.preventDefault()
  await Promise.resolve()
  assert.equal(frozen, false)
  const failed = prepare(async () => failed.event.preventDefault())
  await failed.event.loader()
  assert.equal(frozen, false)
  await assert.rejects(prepare(async () => { throw Error('offline') }).event.loader(), /offline/)
  assert.equal(frozen, false)
  const first = prepare()
  const second = prepare()
  first.controller.abort()
  await second.event.loader()
  fire(doc, 'astro:before-swap', { signal: second.controller.signal })
  assert.equal(frozen, true)
  assert.equal(discarded, 0)
  fire(doc, 'astro:after-swap')
  assert.equal(frozen, false)
  stop()
})
