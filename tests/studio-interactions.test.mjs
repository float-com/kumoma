import test from 'node:test'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import assert from 'node:assert/strict'
import { bindBackdrop } from '../src/lib/backdrop.ts'
import { guardStudio } from '../src/lib/studioGuard.ts'
import { trackVisibleCaret } from '../src/components/studio/visibleCaret.ts'

function fire(node, type, props = {}) {
  const event = new Event(type, { cancelable: true })
  for (const [name, value] of Object.entries(props)) Object.defineProperty(event, name, { value, writable: true })
  node.dispatchEvent(event)
  return event
}

test('只显露缩放前可见且仍在输入的光标，测量后再操作，阅读、选字、失焦与弹窗均不抢滚动', async (t) => {
  let resize, dialog = false
  const original = Object.getOwnPropertyDescriptors(globalThis)
  const env = {
    ResizeObserver: class {
      constructor(callback) { resize = callback }
      observe() {}
      disconnect() { resize = null }
    },
    document: { querySelector: () => dialog ? {} : null },
  }
  for (const [key, value] of Object.entries(env)) {
    Object.defineProperty(globalThis, key, { value, configurable: true })
    t.after(() => original[key] ? Object.defineProperty(globalThis, key, original[key]) : delete globalThis[key])
  }
  const panes = new EventTarget()
  const scrollDOM = Object.assign(new EventTarget(), {
    clientHeight: 600,
    clientWidth: 390,
    closest: (selector) => selector === '.writing-area' ? panes : null,
    getBoundingClientRect: () => ({ top: 0, bottom: scrollDOM.clientHeight }),
  })
  const main = { empty: true, head: 35 }
  let top = 550
  const requests = [], actions = []
  const view = {
    scrollDOM,
    state: { selection: { main, ranges: [main] } },
    hasFocus: true,
    coordsAtPos: () => ({ top, bottom: top + 18 }),
    requestMeasure: (request) => requests.push(request),
    dispatch: (action) => actions.push(action),
  }
  async function measure() {
    for (const request of requests.splice(0)) {
      const value = request.read()
      request.write?.(value)
    }
    await Promise.resolve()
  }
  const tracker = trackVisibleCaret(view)
  for (const mode of ['旋转', '报错', '看前文', '框选', '弹窗', '失焦', '预览', '移动光标', '卸载']) {
    top = mode === '看前文' ? 730 : 550
    main.head = 35
    main.empty = mode !== '框选'
    view.hasFocus = true
    dialog = false
    scrollDOM.clientHeight = 600
    resize()
    await measure()
    fire(scrollDOM, 'scroll')
    await measure()
    const count = actions.length
    scrollDOM.clientHeight = mode === '报错' ? 544 : 200
    resize()
    assert.equal(actions.length, count)
    if (mode === '弹窗') dialog = true
    if (mode === '失焦') view.hasFocus = false
    if (mode === '预览') fire(panes, 'wheel')
    if (mode === '移动光标') main.head = 8
    if (mode === '卸载') tracker.destroy()
    await measure()
    if (mode === '旋转' || mode === '报错') {
      assert.equal(actions.length, count + 1, mode)
      assert.equal(actions.at(-1).effects.value.range.head, 35)
      assert.equal(actions.at(-1).selection, undefined)
    } else assert.equal(actions.length, count, mode)
  }
  assert.equal(resize, null)
})

test('保存抢焦后错误条缩小视口，只滚回原本可见的单光标，不干预主动翻阅、输入法或对话框', async (t) => {
  let resize, hidden, dialog
  const panes = new EventTarget()
  const scroller = Object.assign(new EventTarget(), {
    clientHeight: 520,
    clientWidth: 360,
    closest: (selector) => selector === '.writing-area' ? panes : hidden,
    getBoundingClientRect: () => ({ top: 0, bottom: scroller.clientHeight }),
  })
  const button = {}
  const env = {
    ResizeObserver: class {
      constructor(fn) { resize = fn }
      observe() {}
      disconnect() {}
    },
    document: { activeElement: button, querySelector: () => dialog },
  }
  for (const [key, value] of Object.entries(env)) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { value, configurable: true })
    t.after(() => old ? Object.defineProperty(globalThis, key, old) : delete globalThis[key])
  }
  for (const mode of ['button', 'wheel', 'touchstart', 'pointerdown', 'composing', 'hidden', 'dialog', 'moved', 'multi']) {
    hidden = dialog = false
    const main = { head: 35, empty: true }
    const actions = []
    scroller.clientHeight = 520
    const view = {
      scrollDOM: scroller, state: { selection: { main, ranges: [main] } }, hasFocus: true,
      coordsAtPos: () => ({ top: 480, bottom: 499 }),
      requestMeasure(req) { const result = req.read(); req.write?.(result) },
      dispatch: (action) => actions.push(action),
    }
    const tracker = trackVisibleCaret(view)
    tracker.remember()
    view.hasFocus = false
    tracker.remember()
    if (mode === 'hidden') hidden = true
    if (mode === 'dialog') dialog = true
    if (mode === 'composing') view.composing = true
    if (mode === 'moved') main.head++
    if (mode === 'multi') view.state.selection.ranges.push(main)
    fire(panes, mode)
    scroller.clientHeight = 430
    resize()
    await Promise.resolve()
    assert.equal(actions.length, mode === 'button' ? 1 : 0, mode)
    if (mode === 'button') {
      const effect = actions[0].effects.value
      assert.deepEqual([effect.range.head, effect.y, effect.yMargin], [35, 'nearest', 8])
      assert.equal(actions[0].selection, undefined)
      assert.equal(document.activeElement, button)
    }
    tracker.destroy()
  }
})

test('Q02 首次报错后输入一个字符，视口增高应记住新插入点，第二次报错仍能显露末行', async (t) => {
  let resize
  const env = {
    ResizeObserver: class {
      constructor(fn) { resize = fn }
      observe() {}
      disconnect() {}
    },
    document: { querySelector: () => null },
  }
  for (const [key, value] of Object.entries(env)) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { value, configurable: true })
    t.after(() => old ? Object.defineProperty(globalThis, key, old) : delete globalThis[key])
  }
  for (const method of ['按钮', '快捷键', '翻阅前文', '输入法', '选区']) {
    const panes = new EventTarget()
    const scroller = Object.assign(new EventTarget(), {
      clientHeight: 520, clientWidth: 390,
      closest: (selector) => selector === '.writing-area' ? panes : null,
      getBoundingClientRect: () => ({ top: 0, bottom: scroller.clientHeight }),
    })
    const main = { head: 35, empty: true }
    const actions = []
    const view = {
      scrollDOM: scroller, state: { selection: { main, ranges: [main] } }, hasFocus: true,
      coordsAtPos: () => ({ top: 480, bottom: 499 }),
      requestMeasure(req) { const result = req.read(); req.write?.(result) },
      dispatch: (action) => actions.push(action.effects.value.range.head),
    }
    const tracker = trackVisibleCaret(view)
    tracker.remember()
    view.hasFocus = false
    scroller.clientHeight = 430
    resize()
    await Promise.resolve()
    assert.deepEqual(actions, [35])
    view.hasFocus = true
    main.head++
    scroller.clientHeight = 520
    tracker.remember() // CodeMirror 的首次测量早于 ResizeObserver。
    resize()
    await Promise.resolve()
    if (method === '翻阅前文') fire(panes, 'wheel')
    if (method === '输入法') view.composing = true
    if (method === '选区') main.empty = false
    view.hasFocus = method === '快捷键'
    scroller.clientHeight = 430
    resize()
    await Promise.resolve()
    assert.deepEqual(actions, ['按钮', '快捷键'].includes(method) ? [35, 36] : [35], method)
    assert.equal(view.hasFocus, method === '快捷键')
    tracker.destroy()
  }
})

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
