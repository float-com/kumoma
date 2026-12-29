import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, statSync } from 'node:fs'
import { heroStage } from '../src/config/site.ts'
import { mountStage } from '../src/lib/heroStage.ts'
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
  for (const name of ['kumo-chibi-walk', 'kumo-hug-squirrel', 'xiaohutao-chibi']) {
    const img = footer.match(/<img\b[^>]+>/g).find((tag) => tag.includes(name + '.webp'))
    assert.match(img, /fetchpriority="low"/)
    assert.match(img, /decoding="sync"/)
    assert.doesNotMatch(img, /loading="lazy"/)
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
