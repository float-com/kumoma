import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, statSync } from 'node:fs'
import { heroStage } from '../src/config/site.ts'
import { mountStage } from '../src/lib/heroStage.ts'
import { drawActor, footerSheets, pose, squirrelHitArea } from '../src/lib/footerSprites.ts'
import { hasAsset } from '../scripts/static-audit.mjs'
import { atmosphere, startAtmosphere } from '../src/lib/atmosphere.ts'
import { mockGlobals } from './helpers/components.mjs'

function fixture(t, { theme = 'light', particles = 'on', saveData = false, effectiveType, arrival, readyState = 'complete' } = {}) {
  const root = { dataset: { theme, particles, arrival } }
  const doc = Object.assign(new EventTarget(), { documentElement: root, hidden: false, readyState })
  const connection = Object.assign(new EventTarget(), { saveData, effectiveType })
  let sync,
    intersect,
    listeners = 0
  mockGlobals(t, {
    document: doc,
    navigator: { connection },
    window: Object.assign(new EventTarget(), { IntersectionObserver: true }),
    MutationObserver: class {
      constructor(fn) {
        sync = fn
      }
      observe() {
        listeners++
      }
      disconnect() {
        listeners--
      }
    },
    IntersectionObserver: class {
      constructor(fn) {
        intersect = fn
      }
      observe() {
        listeners++
      }
      disconnect() {
        listeners--
      }
    },
  })

  function element(attrs) {
    return Object.assign(new EventTarget(), {
      ...attrs,
      hasAttribute(name) {
        return name in this
      },
      setAttribute(name, value) {
        this[name] = value
      },
      toggleAttribute(name, active) {
        if (active) this[name] = ''
        else delete this[name]
      },
      removeAttribute(name) {
        delete this[name]
      },
    })
  }
  const layers = ['light', 'dark'].map((scene, i) => {
    const poster = element({ complete: true, naturalWidth: 1280 })
    const video = element({
      dataset: {
        src: i ? heroStage.nightVideo : heroStage.dayVideo,
        poster: i ? heroStage.nightPoster : heroStage.dayPoster,
      },
      paused: true,
      readyState: 4,
      plays: 0,
      currentTime: 0,
      async play() {
        this.plays++
        this.paused = false
        this.dispatchEvent(new Event('playing'))
      },
      pause() {
        this.paused = true
      },
      load() {
        this.currentTime = 0
      },
    })
    return element({
      dataset: { scene },
      video,
      poster,
      querySelector: (s) => (s === 'video' ? video : poster),
    })
  })
  const controller = new AbortController()
  mountStage(
    { dataset: { fallback: '/images/avatar/kumo.webp' }, querySelectorAll: () => layers },
    controller.signal,
  )
  t.after(() => controller.abort())
  const show = (value) => intersect([{ isIntersecting: value }])
  show(true)
  return {
    doc,
    controller,
    connection,
    sync,
    show,
    root: root.dataset,
    listeners: () => listeners,
    layers,
    day: layers[0].video,
    night: layers[1].video,
  }
}

test('大厅随主题单路挂载，四份本地素材齐备，隐藏层没有下载地址', (t) => {
  for (const url of Object.values(heroStage)) assert.ok(statSync('public' + url).size > 0)
  const { root, sync, day, night } = fixture(t, { theme: 'dark' })
  assert.equal(night.src, heroStage.nightVideo)
  assert.equal(night.poster, heroStage.nightPoster)
  assert.equal(night.muted, true)
  assert.equal(day.src, undefined)
  assert.equal(day.poster, undefined)
  root.theme = 'light'
  sync()
  assert.equal(night.paused, true)
  assert.equal(night.src, undefined)
  assert.equal(day.src, heroStage.dayVideo)
  assert.equal(day.plays, 1)
})

test('弱网只取当前主题海报，网络恢复后再播放单轨，降速后释放视频', (t) => {
  const { day, night, connection, root, sync } = fixture(t, { effectiveType: 'slow-2g' })
  assert.equal(day.poster, heroStage.dayPoster)
  assert.equal(day.src, undefined)
  connection.effectiveType = '2g'
  root.theme = 'dark'
  sync()
  assert.equal(night.poster, heroStage.nightPoster)
  assert.equal(night.src, undefined)
  for (const effectiveType of ['3g', '4g']) {
    connection.effectiveType = effectiveType
    connection.dispatchEvent(new Event('change'))
    assert.equal(night.src, heroStage.nightVideo)
    assert.equal(day.src, undefined)
    assert.equal(night.plays, 1)
  }
  connection.effectiveType = 'slow-2g'
  connection.dispatchEvent(new Event('change'))
  assert.equal(night.src, undefined)
  assert.equal(night.paused, true)
})

test('首屏加载完毕才启用视频，页脚三张精灵低优先级同步解码且不懒加载', (t) => {
  const { doc, day } = fixture(t, { readyState: 'interactive' })
  assert.equal(day.poster, heroStage.dayPoster)
  assert.equal(day.src, undefined)
  doc.readyState = 'complete'
  window.dispatchEvent(new Event('load'))
  assert.equal(day.plays, 1)
  const footer = readFileSync('src/components/layout/Footer.astro', 'utf8')
  for (const [key, url] of Object.entries(footerSheets)) {
    assert.ok(footer.includes('spriteSheet(footerSheets.' + key + ','))
    assert.ok(statSync('public' + url).size > 0)
  }
  const source = readFileSync('src/lib/footerSprites.ts', 'utf8')
  assert.match(source, /fetchPriority = 'low'/)
  assert.match(source, /decoding = 'sync'/)
  assert.doesNotMatch(source, /loading = 'lazy'/)
})

test('U4 追逐交错时两个点击中心独立，离开交错区后松鼠热区随跳跃恢复', () => {
  // 取自桌面与手机逐帧实测。桌面上松鼠跳跃时曾盖过云隙中心 16.5px。
  for (const [height, size, offset] of [[95, 50, 31], [80, 42, 24]]) {
    const mid = height / 2
    for (let dx = -size / 2; dx <= size / 2; dx++) {
      const { top, crossing } = squirrelHitArea(dx, mid, offset, size)
      assert.ok(crossing)
      assert.ok(top > mid)
      assert.ok(top <= offset + size / 2)
    }
    assert.deepEqual(squirrelHitArea(90, mid, offset, size), { top: offset, crossing: false })
  }
})

test('U4 产物巡检覆盖全部三份脚本加载的精灵图，缺少任意一份时检测失败', async () => {
  const urls = Object.values(footerSheets)
  assert.equal(new Set(urls).size, 3)
  const { normalize, resolve } = await import('node:path')
  const names = new Set(urls.map((url) => normalize(url.slice(1))))
  for (const url of urls) {
    assert.ok(await hasAsset(resolve('public'), names, url))
    const missing = new Set(names)
    missing.delete(normalize(url.slice(1)))
    assert.equal(await hasAsset(resolve('public'), missing, url), false)
  }
})

test('用户仍开动效时省流独立生效，切换动效重置首帧和下载', (t) => {
  const { root, sync, day, night, connection } = fixture(t, { saveData: true })
  assert.equal(day.poster, heroStage.dayPoster)
  assert.equal(day.src, undefined)
  assert.equal(night.src, undefined)
  connection.saveData = false
  connection.dispatchEvent(new Event('change'))
  day.currentTime = 3
  assert.equal(day.plays, 1)
  root.particles = 'off'
  sync()
  assert.equal(day.paused, true)
  assert.equal(day.currentTime, 0)
  assert.equal(day.src, undefined)
  root.theme = 'dark'
  sync()
  assert.equal(night.poster, heroStage.nightPoster)
  assert.equal(night.src, undefined)
  root.particles = 'on'
  sync()
  assert.equal(night.plays, 1)
})

test('等待云幕和可见视口，暂停保留进度，切页清除全部观察器', (t) => {
  const { root, sync, show, doc, day, controller, listeners } = fixture(t, { arrival: 'hold' })
  for (const phase of ['yes', 'skip']) {
    root.arrival = phase
    sync()
    assert.equal(day.plays, 0)
  }
  delete root.arrival
  sync()
  day.currentTime = 2
  show(false)
  assert.ok(day.paused)
  doc.hidden = true
  show(true)
  assert.equal(day.plays, 1)
  doc.hidden = false
  doc.dispatchEvent(new Event('visibilitychange'))
  assert.equal(day.currentTime, 2)
  assert.equal(day.plays, 2)
  controller.abort()
  assert.equal(listeners(), 0)
  assert.equal(day.src, undefined)
  doc.dispatchEvent(new Event('visibilitychange'))
  assert.equal(day.plays, 2)
})

test('解码错误与播放拒绝稳定回海报，海报损坏回原立绘', async (t) => {
  const { root, sync, day, night, layers } = fixture(t)
  day.dispatchEvent(new Event('error'))
  sync()
  assert.equal(day.plays, 1)
  assert.equal(day.src, undefined)
  assert.equal(layers[0].poster.src, heroStage.dayPoster)
  assert.ok(!layers[0].hasAttribute('data-playing'))
  night.play = async () => {
    throw new Error('blocked')
  }
  root.theme = 'dark'
  sync()
  await Promise.resolve()
  assert.equal(night.src, undefined)
  layers[1].poster.naturalWidth = 0
  layers[1].poster.dispatchEvent(new Event('error'))
  assert.equal(layers[1].poster.src, '/images/avatar/kumo.webp')
})

test('四时段与北半球四季覆盖所有月份和小时，包括临界点', () => {
  const months = [
    'winter',
    'winter',
    'spring',
    'spring',
    'spring',
    'summer',
    'summer',
    'summer',
    'autumn',
    'autumn',
    'autumn',
    'winter',
  ]
  const hours = [
    [0, 4, 'night'],
    [5, 8, 'dawn'],
    [9, 16, 'day'],
    [17, 18, 'dusk'],
    [19, 23, 'night'],
  ]
  for (const [month, season] of months.entries())
    for (const [from, to, daylight] of hours)
      for (let hour = from; hour <= to; hour++)
        assert.deepEqual(atmosphere(new Date(2026, month, 15, hour, 59, 59)), { daylight, season })
})

test('只预约下一整点，回到前台及页面交换重新校时，不覆盖主题', (t) => {
  const root = { dataset: { theme: 'dark' } }
  const doc = Object.assign(new EventTarget(), { documentElement: root })
  const DateClass = Date
  let time = new Date(2026, 1, 28, 23, 59, 59, 900)
  const timers = new Map()
  mockGlobals(t, {
    document: doc,
    Date: class extends DateClass {
      constructor(date) {
        super(date ?? time)
      }
    },
    window: {
      setTimeout(fn, ms) {
        timers.set(fn, ms)
        return fn
      },
    },
    clearTimeout(id) {
      timers.delete(id)
    },
  })
  startAtmosphere()
  assert.deepEqual([...timers.values()], [100])
  assert.equal(root.dataset.season, 'winter')
  time = new DateClass(2026, 2, 1, 0)
  ;[...timers.keys()][0]()
  assert.equal(root.dataset.season, 'spring')
  doc.hidden = true
  doc.dispatchEvent(new Event('visibilitychange'))
  assert.equal(timers.size, 0)
  time = new DateClass(2026, 2, 1, 9)
  doc.hidden = false
  doc.dispatchEvent(new Event('visibilitychange'))
  assert.equal(root.dataset.daylight, 'day')
  assert.equal(root.dataset.theme, 'dark')
  root.dataset.theme = 'light'
  time = new DateClass(2026, 11, 4, 18, 30)
  doc.dispatchEvent(new Event('astro:after-swap'))
  assert.deepEqual(root.dataset, { daylight: 'dusk', season: 'winter', theme: 'light' })
  assert.deepEqual([...timers.values()], [1800000])
})

test('首帧未提交合成器前保持海报可见，首帧就绪后单轨稳定露出', (t) => {
  const { layers, night, root, sync } = fixture(t, { theme: 'light' })
  let pendingFrame
  night.requestVideoFrameCallback = (cb) => {
    pendingFrame = cb
    return 1
  }
  root.theme = 'dark'
  sync()
  assert.equal(night.plays, 1)
  assert.ok(!layers[1].hasAttribute('data-playing'))
  assert.equal(typeof pendingFrame, 'function')
  pendingFrame()
  assert.ok(layers[1].hasAttribute('data-playing'))
})

test('U4 离屏立即露出海报，恢复时拒绝过期回调和超时抢跑，进度保持', async (t) => {
  const { day, layers, show, controller } = fixture(t)
  const frames = []
  const cancelled = []
  day.requestVideoFrameCallback = (cb) => frames.push(cb)
  day.cancelVideoFrameCallback = (id) => cancelled.push(id)
  const playing = () => layers[0].hasAttribute('data-playing')
  assert.ok(playing())
  day.currentTime = 2.8
  show(false)
  assert.ok(!playing() && day.paused)
  show(true)
  show(false)
  assert.deepEqual(cancelled, [1])
  show(true)
  frames[0]()
  await new Promise((done) => setTimeout(done, 165))
  assert.ok(!playing())
  frames[1]()
  assert.ok(playing())
  assert.equal(day.currentTime, 2.8)
  assert.equal(day.src, heroStage.dayVideo)
  controller.abort()
  assert.ok(!playing())
})

test('U4 角色、阴影与两层叶坡共用一张画布，未解码不绘制，单帧切片完整', () => {
  const footer = readFileSync('src/components/layout/Footer.astro', 'utf8')
  const css = readFileSync('src/styles/global.css', 'utf8')
  assert.equal(footer.match(/<canvas\b/g)?.length, 1)
  assert.doesNotMatch(footer + css, /(?:chibi|sq)-(?:strip|hug|rig|shadow|flip|mask)/)
  assert.doesNotMatch(footer, /translate3d|clipPath|createElement\('canvas'\)/)
  assert.match(footer, /drawDriftLayer\(0, dark\)\s+if \(diving\) drawSquirrel\(\)\s+drawDriftLayer\(1, dark\)/)
  const calls = []
  const ctx = { save() {}, restore() {}, rotate() {}, scale() {}, translate() {},
    fillRect() { calls.push('shadow') }, drawImage(...args) { calls.push(args.slice(1, 5)) } }
  for (const [count, w, h] of [[8, 160, 200], [1, 160, 200], [4, 140, 140]]) {
    const sheet = { complete: false, naturalWidth: count * w, naturalHeight: h }
    const render = (frame) => drawActor(ctx, sheet, count, pose(frame), 10, 120, 76, -1, {})
    render(0)
    assert.equal(calls.length, 0)
    sheet.complete = true
    for (let frame = 0; frame < count; frame++) {
      render(frame)
      assert.deepEqual(calls.splice(0), ['shadow', [w * frame, 0, w, h]])
    }
  }
})
