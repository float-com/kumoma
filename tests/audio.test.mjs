import test from 'node:test'
import assert from 'node:assert/strict'
import { mount, mockGlobals, walk, text } from './helpers/components.mjs'
import { unmount } from './helpers/draft-hooks.mjs'
import { expandedQuery, audioPolicy } from '../src/lib/audioPolicy.ts'

const { default: AudioCapsule } = await import('../src/components/layout/AudioCapsule.tsx')
const { default: AssetLightbox } = await import('../src/components/assets/AssetLightbox.tsx')

function player(t, path = '/', responses = [], arrival, panel = null) {
  const store = new Map(),
    history = [],
    warnings = []
  let audio
  let samples = 0
  const media = {
    paused: true,
    volume: 1,
    muted: false,
    error: null,
    isConnected: true,
    src: 'https://localhost/audio/track.m4a',
    load() {
      history.push('load')
      this.error = null
    },
    async play() {
      history.push('play')
      const response = responses.shift()
      if (response) await response()
      this.paused = false
      audio.onPlay({ currentTarget: this })
    },
    pause() {
      this.paused = true
      audio.onPause({ currentTarget: this })
    },
  }
  const ctx = {
    state: 'running',
    currentTime: 1,
    resume: async () => {
      ctx.state = 'running'
    },
    createAnalyser() {
      return { connect: (n) => n, frequencyBinCount: 512, getByteFrequencyData: () => samples++ }
    },
    createGain() {
      return {
        context: ctx,
        connect: (n) => n,
        gain: {
          value: 1,
          cancelScheduledValues() {},
          setValueAtTime(v) {
            this.value = v
            history.push(v)
          },
          linearRampToValueAtTime(v, time) {
            history.push(['gain', v, time])
            this.value = v
          },
        },
      }
    },
    createMediaElementSource(el) {
      history.push(['graph', el.paused, this.state])
      return { connect: (n) => n }
    },
  }
  class Pointer extends Event {
    constructor(name, kind = 'mouse', y = 0) {
      super(name)
      Object.assign(this, {
        pointerType: kind,
        pointerId: 1,
        clientX: 0,
        clientY: y,
        button: 0,
        isPrimary: true,
      })
    }
  }
  const page = Object.assign(new EventTarget(), { querySelector: () => null, hidden: false })
  page.addEventListener('kumoma:toast', (e) => warnings.push(e.detail.title))
  const window = Object.assign(new EventTarget(), {
    kumomaArrival: arrival,
    setTimeout,
    clearTimeout,
    AudioContext: class {
      constructor() {
        return ctx
      }
    },
  })
  const frames = []
  const viewport = Object.assign(new EventTarget(), { matches: true })
  mockGlobals(t, {
    location: new URL(path, 'https://localhost'),
    AudioContext: window.AudioContext,
    window,
    document: page,
    matchMedia: (query) => {
      assert.equal(query, expandedQuery)
      return viewport
    },
    Element: class {},
    PointerEvent: Pointer,
    KeyboardEvent: class extends Event {},
    sessionStorage: {
      getItem: (k) => store.get(k),
      setItem: (k, v) => store.set(k, v),
      removeItem: (k) => store.delete(k),
    },
    cancelAnimationFrame(id) {
      if (id) frames[id - 1] = null
    },
    requestAnimationFrame: (fn) => frames.push(fn),
  })
  const view = mount(() => {
    const policy = audioPolicy(path, false, false)
    const result = AudioCapsule({ initialQuiet: policy.quiet, initialCompact: policy.compact })
    if (panel) result.props.ref.current = panel
    audio = walk(result).find((n) => n.type === 'audio').props
    audio.ref.current = media
    walk(result).find((n) => n.props.className === 'waveform').props.ref.current = { querySelectorAll: () => [] }
    return result
  })
  const route = (path) => {
    const to = new URL(path, location)
    page.dispatchEvent(Object.assign(new Event('astro:before-swap'), { to }))
    location.href = to.href
    page.dispatchEvent(new Event('astro:after-swap'))
  }
  return {
    view,
    ctx,
    history,
    media,
    store,
    warnings,
    frames,
    responses,
    route,
    get samples() {
      return samples
    },
    resize(width, height, fine = true) {
      viewport.matches = width >= 1200 && height >= 720 && fine
      window.dispatchEvent(new Event('resize'))
    },
    record: () => view.find((n) => n.props.className === 'record-button').onClick(),
    press: () => view.find((n) => n.props.className === 'music-switch cut').onClick(),
    point: (...args) => page.dispatchEvent(new Pointer(...args)),
    pointAt(selector, name, kind = 'mouse') {
      const target = new Element()
      target.closest = (query) => (query.split(/,\s*/).includes(selector) ? target : null)
      const event = new Pointer(name, kind)
      Object.defineProperty(event, 'target', { value: target })
      page.dispatchEvent(event)
    },
    type: (selector) => {
      const target = new Element()
      target.closest = (query) => (query.split(/,\s*/).includes(selector) ? target : null)
      const event = new KeyboardEvent('keydown')
      Object.defineProperty(event, 'target', { value: target })
      page.dispatchEvent(event)
    },
    get audio() {
      return audio
    },
  }
}

test('Q01 仅避让主文章库删除键和叶签，跳过未渲染行后才读取布局', (t) => {
  const props = new Map()
  const panel = {
    offsetHeight: 54, offsetWidth: 54, querySelector: () => ({ querySelector: () => null }),
    style: { setProperty: (key, value) => props.set(key, value) },
    toggleAttribute() {},
  }
  mockGlobals(t, {
    ResizeObserver: class { observe() {} disconnect() {} },
    getComputedStyle: () => ({ marginLeft: '0', marginRight: '10', marginTop: '0', marginBottom: '10' }),
  })
  const { frames } = player(t, '/studio/', [], undefined, panel)
  document.documentElement = { clientWidth: 390 }
  window.innerHeight = 844
  const skipped = {
    checkVisibility(options) { assert.equal(options.contentVisibilityAuto, true); return false },
    get offsetWidth() { assert.fail('屏外未渲染行不可读宽度') },
  }
  const target = {
    offsetWidth: 32, closest: () => null,
    getBoundingClientRect: () => ({ left: 340, right: 372, top: 790, bottom: 822 }),
  }
  for (const selector of ['.library-panel .library-list .row-remove', '[data-leaf-relay]']) {
    document.querySelectorAll = (query) => {
      const selectors = query.split(',')
      assert.ok(selectors.includes(selector))
      assert.ok(!selectors.includes('.library-list .row-remove'))
      return [skipped, target]
    }
    window.dispatchEvent(new Event('scroll'))
    frames.shift()()
    assert.equal(props.get('--dock-lift'), '52px')
    document.querySelectorAll = () => []
    window.dispatchEvent(new Event('scroll'))
    frames.shift()()
    assert.equal(props.get('--dock-lift'), '0px')
  }
})

function preview(id, active) {
  document.dispatchEvent(new CustomEvent('kumoma:preview-audio', { detail: { id, active } }))
}

test('Q03 试听的播放、暂停、播完、错误和卸载都使用同一实例标识', (t) => {
  const events = []
  mockGlobals(t, { document: new EventTarget() })
  document.addEventListener('kumoma:preview-audio', (e) => events.push(e.detail))
  const asset = { id: 'wind', image: '/cover.svg', file: '/wind.m4a' }
  const el = { pause() {} }
  const view = mount(() => {
    const result = AssetLightbox({ asset, close() {} })
    walk(result).find((n) => n.type === 'audio').props.ref.current = el
    return result
  })
  for (const stop of ['onPause', 'onEnded', 'onError', 'unmount']) {
    view.find((n) => n.type === 'audio').onPlay()
    if (stop === 'unmount') unmount()
    else view.find((n) => n.type === 'audio')[stop]()
  }
  assert.deepEqual(events.map((e) => e.active), [true, false, true, false, true, false, true, false])
  assert.ok(events.every((e) => typeof e.id === 'string' && e.id && e.id === events[0].id))
})

test('Q03 多个试听按标识去重，最后一个结束才恢复增益，始终不再调用 play', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { view, media, history, route } = player(t, '/assets/')
  await view.flush()
  preview('a', true)
  preview('a', true)
  preview('b', true)
  assert.deepEqual(history.at(-1), ['gain', 0, 1.09])
  t.mock.timers.tick(120)
  assert.equal(media.muted, true)
  assert.equal(media.paused, false)
  assert.equal(view.find((n) => n.props.className === 'music-switch cut')['aria-label'], '关闭音乐')
  preview('a', false)
  preview('a', false)
  assert.equal(media.muted, true)
  preview('b', false)
  assert.equal(media.muted, false)
  assert.deepEqual(history.at(-1), ['gain', 0.45, 1.8])
  preview('c', true)
  route('/blog/')
  t.mock.timers.tick(120)
  assert.equal(media.muted, false)
  assert.deepEqual(history.at(-1), ['gain', 0.45, 1.8])
  assert.equal(history.filter((entry) => entry === 'play').length, 1)
})

test('Q03 主动关闭、原本暂停或静音、原生暂停、切入静默页都不能由试听唤醒', async (t) => {
  const { view, media, history, press, store, route } = player(t, '/assets/')
  await view.flush()
  media.muted = true
  const count = history.length
  preview('a', true)
  preview('a', false)
  assert.equal(media.muted, true)
  assert.equal(history.length, count)
  media.muted = false
  preview('a', true)
  press()
  preview('a', false)
  preview('b', true)
  preview('b', false)
  assert.equal(media.paused, true)
  assert.equal(store.get('kumoma-music-off'), '1')
  assert.equal(history.filter((entry) => entry === 'play').length, 1)
  press()
  await view.flush()
  assert.equal(media.muted, false)
  preview('a', true)
  media.pause()
  preview('a', false)
  assert.equal(media.paused, true)
  assert.deepEqual(history.at(-1), ['gain', 0, 1.09])
  press()
  await view.flush()
  preview('b', true)
  route('/resume/')
  preview('b', false)
  assert.deepEqual(history.at(-1), ['gain', 0, 1.09])
  assert.equal(history.filter((entry) => entry === 'play').length, 3)
  press()
})

test('Q03 原生音量回退路径也能在试听中压低并恢复，关停后仍保持关闭', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { view, media, ctx, frames, history, press } = player(t, '/studio/')
  ctx.state = 'suspended'
  ctx.resume = async () => { throw Error('blocked') }
  press()
  await view.flush()
  const tick = () => frames.splice(0).forEach((fn) => fn?.(performance.now() + 1000))
  tick()
  assert.equal(media.volume, 0.45)
  preview('a', true)
  tick()
  t.mock.timers.tick(120)
  assert.equal(media.volume, 0)
  assert.equal(media.muted, true)
  preview('a', false)
  preview('b', true) // 在上一段恢复的第一帧之前立刻切换试听。
  tick()
  t.mock.timers.tick(120)
  assert.equal(media.volume, 0)
  assert.equal(media.muted, true)
  preview('b', false)
  tick()
  assert.equal(media.volume, 0.45)
  assert.equal(media.muted, false)
  preview('b', true)
  press()
  preview('b', false)
  tick()
  assert.equal(media.paused, true)
  assert.deepEqual(history, ['play'])
})

test('晚于跳过手势挂载时不开启音乐，下一次正常手势仍可播放', async (t) => {
  const { view, history, point, media } = player(t, '/', [], Promise.resolve(false))
  await view.flush()
  assert.ok(!history.includes('play'))
  point('pointerdown')
  await view.flush()
  assert.equal(media.paused, false)
})

test('下拉菜单、表单和编辑器拒绝鼠标、触摸和键盘唤醒，仍可在普通内容区首次播放', async (t) => {
  const { view, history, pointAt, type } = player(t, '/', [], Promise.resolve(false))
  await view.flush()
  for (const selector of [
    '.nav-caret-btn', '.nav-dropdown', '.nav-toggle', 'input', 'textarea', 'select',
    'label', '[contenteditable]', '.cm-editor', 'form',
  ]) {
    pointAt(selector, 'pointerdown')
    pointAt(selector, 'pointerdown', 'touch')
    pointAt(selector, 'pointerup', 'touch')
    type(selector)
    await view.flush()
    assert.ok(!history.includes('play'), selector)
  }
  pointAt('main', 'pointerdown', 'touch')
  pointAt('main', 'pointerup', 'touch')
  await view.flush()
  assert.equal(history.filter((entry) => entry === 'play').length, 1)
})

test('直达写作台即使有播放许可也不探播，轻触密码框静默，普通区域仍可唤醒', async (t) => {
  const { view, history, pointAt } = player(t, '/studio/')
  await view.flush()
  pointAt('input', 'pointerdown', 'touch')
  pointAt('input', 'pointerup', 'touch')
  await view.flush()
  assert.ok(!history.includes('play'))
  pointAt('main', 'pointerdown', 'touch')
  pointAt('main', 'pointerup', 'touch')
  await view.flush()
  assert.equal(history.filter((entry) => entry === 'play').length, 1)
})

test('自然收幕后才探测播放许可', async (t) => {
  const arrival = Promise.withResolvers()
  const { view, history } = player(t, '/', [], arrival.promise)
  await view.flush()
  assert.ok(!history.includes('play'))
  arrival.resolve(true)
  await view.flush()
  assert.equal(history.filter((item) => item === 'play').length, 1)
})

test('首页横竖屏及路由往返使用同一折叠条件，尊重手动收起，不重建音源', async (t) => {
  const { view, resize, record, route, history } = player(t)
  const compact = async () => (await view.flush()).props['data-compact']
  assert.equal(await compact(), false)
  for (const args of [[390, 844], [844, 390], [1440, 710], [1280, 800, false], [1024, 768]]) {
    resize(...args)
    assert.equal(await compact(), true)
  }
  resize(1200, 720)
  assert.equal(await compact(), false)
  route('/blog/')
  assert.equal(await compact(), true)
  route('/')
  assert.equal(await compact(), false)
  record()
  assert.equal(await compact(), true)
  route('/works/')
  route('/')
  resize(1440, 900)
  window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }))
  assert.equal(await compact(), true)
  assert.equal(history.filter((entry) => entry === 'play').length, 1)
})

test('收起后停止频谱取样，小唱片一键关闭，换页后保持关停', async (t) => {
  const instance = player(t)
  const { view, frames, record, route, media, store } = instance
  await view.flush()
  frames.at(-1)(100)
  assert.equal(instance.samples, 1)
  record()
  const folded = await view.flush()
  assert.equal(folded.props['data-playing'], true)
  assert.equal(frames.at(-1), null)
  assert.equal(view.find((n) => n.props.className === 'record-button')['aria-label'], '关闭音乐')
  record()
  await view.flush()
  assert.equal(media.paused, true)
  assert.equal(store.get('kumoma-music-off'), '1')
  route('/works/')
  route('/')
  assert.equal((await view.flush()).props['data-playing'], false)
})

test('编辑顶栏与原生弹窗共享可聚焦停播按钮，关闭后解除挂载且不自启', async (t) => {
  for (const stopInDialog of [false, true]) {
    const { view, media, history, route, point } = player(t)
    await view.flush()
    route('/studio/')
    const writer = { nodeType: 1, isConnected: true }
    const modal = { nodeType: 1, isConnected: true }
    let open = false
    document.querySelector = (selector) => selector === '.writer-music' ? writer : open ? modal : null
    document.dispatchEvent(new Event('kumoma:writer-music'))
    const shortcut = async () => (await view.flush()).props.children.find((child) => child?.containerInfo)
    assert.equal((await shortcut()).containerInfo, writer)
    open = true
    document.dispatchEvent(new Event('kumoma:dialog'))
    assert.equal((await shortcut()).containerInfo, modal)
    if (!stopInDialog) {
      open = false
      document.dispatchEvent(new Event('kumoma:dialog'))
    }
    const dock = await shortcut()
    assert.equal(dock.containerInfo, stopInDialog ? modal : writer)
    assert.equal(dock.children.type, 'button')
    assert.equal(dock.children.props.type, 'button')
    assert.equal(dock.children.props['aria-label'], '快捷关闭音乐')
    dock.children.props.onClick()
    assert.equal(await shortcut(), undefined)
    route('/')
    point('pointerdown')
    await view.flush()
    assert.equal(media.paused, true)
    assert.equal(history.filter((entry) => entry === 'play').length, 1)
  }
})

test('探测和首次交互两次被拒时不接管输出，下一次触摸轻点可起播，滑动不唤醒', async (t) => {
  const denied = () => Promise.reject(new DOMException('blocked', 'NotAllowedError'))
  const { media, history, point, view, route } = player(t, '/blog/', [denied, denied])
  assert.match(text(await view.flush()), /点击任意处播放/)
  point('pointerdown')
  assert.match(text(await view.flush()), /点击任意处播放/)
  point('pointerdown', 'touch', 10)
  point('pointerup', 'touch', 160)
  assert.deepEqual(history, ['play', 'play'])
  point('pointerdown', 'touch')
  point('pointerup', 'touch')
  await view.flush()
  assert.deepEqual(history, ['play', 'play', 'play', ['graph', false, 'running'], 0, ['gain', 0.45, 1.8]])
  route('/resume/')
  point('pointerdown')
  const ui = await view.flush()
  assert.equal(ui.props['data-compact'], true)
  assert.equal(media.paused, false)
  assert.equal(ui.props['data-playing'], true)
  assert.equal(history.filter((v) => v === 'play').length, 3)
})

test('探测失败不发警告，后续仅手动重开才重载媒体', async (t) => {
  const { media, history, point, view, warnings, press } = player(t, '/about/', [
    () => Promise.reject(new DOMException('502', 'NotSupportedError')),
  ])
  await view.flush()
  assert.deepEqual(warnings, [])
  media.error = { code: 4 }
  point('pointerdown')
  await view.flush()
  assert.deepEqual(history, ['play'])
  press()
  await view.flush()
  assert.deepEqual(history.slice(0, 4), ['play', 'load', 'play', ['graph', false, 'running']])
})

test('策略拒播后输入控件不唤醒，媒体失败只警告一次，普通交互不反复重载', async (t) => {
  const denied = () => Promise.reject(new DOMException('blocked', 'NotAllowedError'))
  const { media, history, point, type, view, warnings, press, route } = player(t, '/', [
    denied,
    () => {
      media.error = { code: 4 }
      throw new DOMException('404', 'NotSupportedError')
    },
  ])
  await view.flush()
  for (const selector of ['input', 'textarea', 'select', '[contenteditable]', '.cm-editor']) type(selector)
  await view.flush()
  assert.deepEqual(history, ['play'])
  point('pointerdown')
  assert.doesNotMatch(text(await view.flush()), /点击任意处播放/)
  route('/resume/')
  route('/studio/')
  for (let i = 0; i < 5; i++) {
    point('pointerdown')
    type('input')
    await view.flush()
  }
  assert.deepEqual(history, ['play', 'play'])
  assert.deepEqual(warnings, ['音频暂时不可用'])
  press()
  assert.equal((await view.flush()).props['data-playing'], true)
  assert.deepEqual(history.slice(2, 4), ['load', 'play'])
})

test('资源不可用但浏览器尚未填充 error 时，仍只在手动开启时重载', async (t) => {
  const { history, point, view, press } = player(t, '/', [
    () => Promise.reject(new DOMException('不可解码', 'NotSupportedError')),
  ])
  await view.flush()
  point('pointerdown')
  await view.flush()
  assert.deepEqual(history, ['play'])
  press()
  assert.equal((await view.flush()).props['data-playing'], true)
  assert.deepEqual(history.slice(1, 3), ['load', 'play'])
})

test('媒体自身报告不可用时，即使同时收到策略拒绝也不会保留自动起播', async (t) => {
  const { media, point, history, view } = player(t, '/', [
    () => Promise.reject(new DOMException('blocked', 'NotAllowedError')),
  ])
  media.error = { code: 3 }
  await view.flush()
  point('pointerdown')
  assert.doesNotMatch(text(await view.flush()), /点击任意处播放/)
  assert.deepEqual(history, ['play'])
})

test('有媒体错误先重载，明确关停后拒绝外部恢复，手动重开不重复接图', async (t) => {
  const { view, history, media, store, press, point } = player(t, '/resume/')
  await view.flush()
  media.error = { code: 4 }
  press()
  await view.flush()
  assert.deepEqual(history.slice(0, 3), ['load', 'play', ['graph', false, 'running']])
  press()
  await view.flush()
  assert.equal(store.get('kumoma-music-off'), '1')
  await media.play()
  point('pointerdown')
  assert.equal(media.paused, true)
  assert.equal((await view.flush()).props['data-playing'], false)
  press()
  await view.flush()
  assert.equal(store.size, 0)
  assert.equal(history.filter((e) => e[0] === 'graph').length, 1)
  assert.deepEqual(history.at(-1), ['gain', 0.45, 1.8])
})

test('上下文恢复被拒走原生淡入，延迟成功才接图，外部暂停恢复后增益非零', async (t) => {
  const { view, history, media, frames, ctx, point, route } = player(t, '/resume/')
  route('/works/')
  ctx.state = 'suspended'
  ctx.resume = async () => {
    throw Error('blocked')
  }
  point('pointerdown')
  await view.flush()
  frames.shift()(performance.now() + 1000)
  assert.equal(media.volume, 0.45)
  assert.deepEqual(history, ['play'])
  media.pause()
  await view.flush()
  const active = Promise.withResolvers()
  ctx.resume = () => active.promise
  await media.play()
  await view.flush()
  assert.deepEqual(history, ['play', 'play'])
  ctx.state = 'running'
  active.resolve()
  assert.equal((await view.flush()).props['data-playing'], true)
  assert.deepEqual(history.at(-1), ['gain', 0.45, 1.8])
})

test('直达简历免探测，启动尚未完成切入简历会取消，迟到的 play 事件不能自动复活', async (t) => {
  const { view, history, media, responses, route, point } = player(t, '/resume/')
  assert.deepEqual(history, [])
  route('/works/')
  const gate = Promise.withResolvers()
  responses.push(() => gate.promise)
  point('pointerdown')
  route('/resume/')
  gate.resolve()
  assert.equal((await view.flush()).props['data-playing'], false)
  assert.equal(media.paused, true)
  assert.deepEqual(history, ['play'])
})
