import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { dialogueDeck } from '../src/lib/greetings.ts'
import { site } from '../src/config/site.ts'
import { achievements } from '../src/config/achievements.ts'
import { mockGlobals, mount, text } from './helpers/components.mjs'

const { default: AvgDialogueBox } = await import('../src/components/bento/AvgDialogueBox.tsx')
const { default: SearchModal } = await import('../src/components/layout/SearchModal.tsx')
const { assets } = await import('../src/config/assets.ts')

function script(path) {
  const file = readFileSync(path, 'utf8')
  const source = path.endsWith('.astro')
    ? file.match(/<script>([\s\S]+?)<\/script>/)[1].replace(/^\s*import .*$/m, '')
    : file
  return ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
  }).outputText
}

function fire(el, type, params = {}) {
  const e = Object.assign(new Event(type, { cancelable: true }), params)
  el.dispatchEvent(e)
  return e
}

function topBar() {
  class Node extends EventTarget {
    dataset = {}
    classes = new Set()
    classList = {
      toggle: (key, added) => (added ? this.classes.add(key) : this.classes.delete(key)),
      contains: (key) => this.classes.has(key),
    }
    querySelector() {
      return null
    }
    contains(other) {
      return other === this
    }
    setAttribute(key, value) {
      this[key] = value
    }
  }
  const toggle = new Node(),
    header = new Node(),
    nav = new Node(),
    group = new Node(),
    caret = new Node()
  const dropdown = new Node()
  group.querySelector = (selector) => selector === '.nav-dropdown' ? dropdown : null
  nav.querySelector = (selector) => (selector === '.nav-group' ? group : caret)
  caret.focus = () => {
    doc.activeElement = caret
  }
  const offsets = []
  const ring = {
    style: {
      set strokeDashoffset(value) {
        offsets.push(Number(value))
      },
    },
  }
  header.querySelector = (selector) => selector === '[data-scroll-ring]' ? ring : null
  toggle.focus = () => { doc.activeElement = toggle }
  const hover = Object.assign(new EventTarget(), { matches: true })
  const doc = Object.assign(new EventTarget(), {
    documentElement: { scrollHeight: 2300, dataset: {} },
    getElementById: () => nav,
    querySelector: (selector) =>
      selector === '.nav-toggle' ? toggle : selector === '.topbar' ? header : null,
  })
  const controller = new AbortController()
  const timers = new Map()
  const window = Object.assign(new EventTarget(), { scrollY: 500, innerHeight: 800,
    setTimeout(fn, delay) { timers.set(delay, fn); return delay },
    clearTimeout(id) { timers.delete(id) },
  })
  group.closest = () => group
  runInNewContext(script('src/components/layout/TopBar.astro'), {
    Node,
    Element: Node,
    document: doc,
    window,
    location: { pathname: '/' },
    onPage: (fn) => fn(controller.signal),
    matchMedia: (q) => (q.includes('hover') ? hover : new EventTarget()),
  })
  return { header, group, caret, dropdown, toggle, hover, window, doc, offsets, controller, timers }
}

test('关于入口移出缓冲可取消，点击和路由准备阶段立即闭合，重开与卸载清理定时器', () => {
  const { group, caret, dropdown, doc, timers, controller } = topBar()
  const enter = () => fire(group, 'pointerenter', { pointerType: 'mouse' })
  const leave = () => fire(group, 'pointerleave')
  enter()
  assert.equal(dropdown.inert, false)
  leave()
  assert.ok(timers.has(120))
  assert.equal(caret['aria-expanded'], 'true')
  enter()
  assert.equal(timers.size, 0)
  leave()
  timers.get(120)()
  assert.equal(caret['aria-expanded'], 'false')
  timers.clear()
  for (const close of [() => fire(group, 'click'), () => fire(doc, 'astro:before-preparation')]) {
    enter()
    assert.equal(group.dataset.instantClose, undefined)
    leave()
    close()
    assert.equal(group.dataset.instantClose, 'true')
    assert.equal(dropdown.inert, true)
    assert.equal(caret['aria-expanded'], 'false')
    assert.equal(timers.size, 0)
  }
  enter()
  leave()
  controller.abort()
  assert.equal(timers.size, 0)
})

test('滚动后仍可访问导航，回顶环按百分比去重，保留键盘与触屏子菜单', () => {
  const { header, caret, toggle, hover, window, doc, offsets, controller } = topBar()
  assert.equal(header.dataset.pastFold, 'true')
  assert.equal(offsets.length, 1)
  window.scrollY++
  fire(window, 'scroll')
  assert.equal(offsets.length, 1)
  window.scrollY = 750
  fire(window, 'scroll')
  assert.equal(offsets.length, 2)
  assert.equal(offsets[1], Math.PI * 12)
  fire(header, 'focusin')
  fire(header, 'focusout', { relatedTarget: null })
  assert.equal(header.dataset.scrolled, undefined)
  assert.doesNotMatch(readFileSync('src/components/layout/TopBar.astro', 'utf8'), /NodeStatus|data-scroll-pct|nav-scroll-pill/)
  assert.doesNotMatch(readFileSync('src/styles/global.css', 'utf8'), /data-scrolled/)
  fire(toggle, 'click')
  assert.equal(toggle['aria-expanded'], 'true')
  fire(doc, 'keydown', { ctrlKey: true, key: 'k' })
  assert.equal(toggle['aria-expanded'], 'false')
  hover.matches = false
  fire(hover, 'change')
  fire(toggle, 'click')
  fire(doc, 'keydown', { key: 'Escape' })
  assert.equal(doc.activeElement, toggle)
  assert.equal(toggle['aria-expanded'], 'false')
  window.scrollY = 0
  fire(window, 'scroll')
  assert.equal(header.dataset.pastFold, 'false')
  fire(caret, 'click')
  assert.equal(caret['aria-expanded'], 'true')
  fire(doc, 'keydown', { key: 'Escape' })
  assert.equal(caret['aria-expanded'], 'false')
  assert.equal(doc.activeElement, caret)
  fire(caret, 'click')
  fire(caret, 'click')
  assert.equal(caret['aria-expanded'], 'false')
  controller.abort()
})

function motion() {
  const timers = new Map()
  let next = 0
  const clearTimeout = (id) => timers.delete(id)
  const window = Object.assign(new EventTarget(), {
    innerHeight: 600,
    setTimeout: (fn, ms) => {
      timers.set(++next, { fn, ms })
      return next
    },
  })
  const beam = { dataset: {} }
  const doc = Object.assign(new EventTarget(), {
    documentElement: { dataset: {} },
    querySelectorAll: () => [],
    querySelector: () => beam,
  })
  const location = new URL('https://unit.invalid/about/')
  const env = {
    window,
    document: doc,
    location,
    clearTimeout,
    queueMicrotask,
    matchMedia: () => new EventTarget(),
    MutationObserver: class {
      observe() {}
    },
    cancelAnimationFrame() {},
  }
  runInNewContext(script('src/lib/motion.ts'), env)
  const start = (path = '/works/', loader) => {
    const controller = new AbortController()
    const event = fire(doc, 'astro:before-preparation', {
      from: new URL(location),
      to: new URL(path, location),
      signal: controller.signal,
      loader,
    })
    return { event, controller }
  }
  const expire = (ms) => {
    for (const [id, timer] of [...timers]) if (timer.ms === ms && timers.delete(id)) timer.fn()
  }
  return { env, doc, beam, timers, expire, start }
}

test('旧导航的取消、超时、换页和迟到的 page-load 不打断新光束，锚点和无响应路由均能清理', async () => {
  const { doc, start, beam, timers, expire } = motion()
  const old = start()
  const stale = [...timers.values()][0]
  const fresh = start('/blog/')
  old.controller.abort()
  fire(doc, 'astro:before-swap', { signal: old.event.signal })
  fire(doc, 'astro:page-load')
  stale.fn()
  assert.equal(beam.dataset.state, 'loading')
  fresh.controller.abort()
  expire(420)
  assert.equal(beam.dataset.state, undefined)
  const slow = start('/slow/', async () => {
    await Promise.resolve()
    slow.event.preventDefault()
  })
  await slow.event.loader()
  expire(420)
  assert.equal(beam.dataset.state, undefined)
  const broken = start('/broken/', async () => {
    throw Error('页面未取回')
  })
  await assert.rejects(broken.event.loader(), /页面未取回/)
  expire(420)
  assert.equal(beam.dataset.state, undefined)
  for (const cancel of [
    () => start('/about/#guestbook'),
    () => fire(doc, 'kumoma:route-cancel'),
    () => expire(8000),
    ({ event }) => event.preventDefault(),
    ({ event }) => fire(doc, 'astro:before-swap', { signal: event.signal }),
  ]) {
    cancel(start())
    await Promise.resolve()
    expire(420)
    assert.equal(beam.dataset.state, undefined)
    assert.equal(timers.size, 0)
  }
})

test('卡片只响应本身的入场动画，零大小卡片不写 NaN，超时移除监听', () => {
  const { env, timers, expire } = motion()
  const el = Object.assign(new EventTarget(), {
    dataset: {},
    style: { setProperty() {}, removeProperty() {} },
    getBoundingClientRect: () => ({ width: 0, height: 0 }),
  })
  env.point(el, { clientX: 0, clientY: 0 })
  assert.equal(el.dataset.lit, undefined)
  env.markShown(el, 20)
  const child = Object.assign(new Event('animationend'), { animationName: 'card-glide-up' })
  Object.defineProperty(child, 'target', { value: new EventTarget() })
  el.dispatchEvent(child)
  fire(el, 'animationend', { animationName: 'pulse' })
  assert.equal(el.dataset.reveal, 'shown')
  fire(el, 'animationend', { animationName: 'card-glide-up' })
  assert.equal(el.dataset.reveal, 'done')
  assert.equal(timers.size, 0)
  env.markShown(el, 20)
  expire(670)
  assert.equal(el.dataset.reveal, 'done')
})

test('Ctrl+K 异步插入文章后按链接保持高亮，缩短后钳位，回车与高亮始终一致', async (t) => {
  const request = Promise.withResolvers()
  const clicks = []
  mockGlobals(t, {
    document: Object.assign(new EventTarget(), {
      getElementById: (id) => ({
        scrollIntoView() {},
        click() {
          clicks.push(id)
        },
      }),
    }),
    window: new EventTarget(),
    fetch: (path) =>
      path === '/search-index.json'
        ? Promise.resolve({ ok: true, json: async () => entries })
        : path === '/api/posts' ? request.promise : Promise.resolve(Response.json({ items: [] })),
  })
  const entries = ['first', 'last'].map((id) => ({
    title: id,
    keywords: 'test',
    href: '/' + id + '/',
    type: '页面',
  }))
  const view = mount(SearchModal)
  view.find((n) => n.props.className?.includes('search-trigger')).onClick()
  view.draw()
  await view.flush()
  const input = () => view.find((n) => n.type === 'input')
  const choice = () => view.find((n) => n.props.className === 'selected')
  const key = (key, isComposing = false) =>
    input().onKeyDown({ key, nativeEvent: { isComposing }, preventDefault() {} })
  key('ArrowUp')
  const initial = choice()
  assert.equal(initial.href, '/last/')
  request.resolve(Response.json([{ title: '新增', slug: 'live', tags: [] }]))
  await view.flush()
  assert.equal(choice().href, initial.href)
  assert.notEqual(choice().id, initial.id)
  entries.pop()
  assert.equal(choice().href, '/first/')
  key('Enter', true)
  assert.deepEqual(clicks, [])
  key('Enter')
  assert.deepEqual(clicks, [choice().id])
  input().onChange({ target: { value: '不会有这个词' } })
  key('Enter')
  assert.equal(clicks.length, 1)
})

test('每轮台词都包含第 0 句且不重复，轮次交界不连读，音频格式来自当前文件', () => {
  const total = site.dialogue.length
  let previous = null
  for (let i = 0; i < 3; i++) {
    const round = dialogueDeck(total, previous, () => 0.999)
    assert.equal(new Set(round).size, total)
    assert.ok(round.includes(0))
    assert.notEqual(round.at(-1), previous)
    previous = round[0]
  }
  const audio = assets.find((a) => a.id === 'music')
  assert.equal(audio.format, site.now.audio.split('.').at(-1).toUpperCase())
  assert.equal(audio.size, '32 秒 · 循环')
})

test('问候和 5 连触隐藏回应不计入倾听风声，跨页重复普通台词只算一次，第三句解锁', async (t) => {
  const lines = new Map([['kumoma-wind-lines', JSON.stringify([site.dialogue[0]])]])
  const doc = Object.assign(new EventTarget(), { documentElement: { dataset: { particles: 'off' } } })
  const seen = []
  doc.addEventListener('kumoma:achievement', (e) => seen.push(e.detail.id))
  mockGlobals(t, {
    document: doc,
    window: { setInterval: () => 0 },
    MutationObserver: class {
      observe() {}
    },
    localStorage: { getItem: (key) => lines.get(key), setItem: (key, value) => lines.set(key, value) },
  })
  t.mock.method(Math, 'random', () => 0)
  const view = mount(AvgDialogueBox)
  await view.flush()
  for (let i = 0; i < 5; i++) fire(doc, 'kumoma:kumo-tap')
  await view.flush()
  assert.deepEqual(seen, ['knock'])
  const next = () => view.find((n) => n.props.className === 'dialogue-step').onClick()
  next()
  assert.ok(text(await view.flush()).includes(site.dialogue[0]))
  next()
  await view.flush()
  assert.deepEqual(seen, ['knock'])
  next()
  await view.flush()
  assert.deepEqual(seen, ['knock', 'wind'])
  const wind = achievements.find((item) => item.id === 'wind')
  for (const copy of [wind.hint, wind.detail]) assert.match(copy, /3 句不同/)
})
