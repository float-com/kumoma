import test from 'node:test'
import assert from 'node:assert/strict'
import { mockGlobals, mount } from './helpers/components.mjs'
import { dialogueUnits, greeting } from '../src/lib/greetings.ts'
import { site } from '../src/config/site.ts'
import { demoProps, projects, projectTitle } from '../src/config/projects.ts'

const { unlock, watchAchievements } = await import('../src/lib/feedback.ts')
const { default: AvgDialogueBox } = await import('../src/components/bento/AvgDialogueBox.tsx')

test('首次试玩时先记账，合并同 ID，退出最后一个受保护场景后只显示一条', (t) => {
  const saved = new Map()
  const timers = new Map()
  const shown = []
  let modal = false
  let observe, finish
  const doc = Object.assign(new EventTarget(), {
    documentElement: { dataset: {} },
    querySelector: (selector) => selector === 'dialog[open]' && modal,
  })
  mockGlobals(t, {
    document: doc,
    localStorage: { getItem: (k) => saved.get(k), setItem: (k, v) => saved.set(k, v) },
    MutationObserver: class {
      constructor(fn) {
        observe = fn
      }
      observe() {}
    },
    window: {
      setTimeout(fn) {
        timers.set(fn, fn)
        return fn
      },
    },
    clearTimeout: (id) => timers.delete(id),
  })
  const tick = () => {
    for (const fn of [...timers.keys()]) if (timers.delete(fn)) fn()
  }
  watchAchievements((notice, done) => {
    shown.push(notice)
    finish = done
    return () => shown.pop()
  })
  unlock('arrival')
  modal = true
  doc.dispatchEvent(new Event('kumoma:dialog'))
  unlock('light')
  doc.dispatchEvent(new CustomEvent('kumoma:achievement', { detail: { id: 'light' } }))
  assert.deepEqual(JSON.parse(saved.get('kumoma-achievements')), ['arrival', 'light'])
  tick()
  assert.equal(shown.length, 0)
  modal = false
  doc.documentElement.dataset.studioFocus = 'true'
  observe()
  tick()
  assert.equal(shown.length, 0)
  doc.activeElement = { closest: () => true }
  delete doc.documentElement.dataset.studioFocus
  observe()
  tick()
  assert.equal(shown.length, 0)
  doc.activeElement = null
  doc.dispatchEvent(new Event('focusout'))
  tick()
  assert.deepEqual(shown, [{ kind: 'achievement', title: '收下 2 枚徽章', merged: true }])
  // 已显示的提示也要让开新弹窗，延后恢复，超时后不再重复。
  modal = true
  observe()
  assert.equal(shown.length, 0)
  modal = false
  observe()
  tick()
  assert.equal(shown.length, 1)
  finish()
  unlock('light')
  observe()
  tick()
  assert.equal(shown.length, 1)
})

test('诗意祝福只在公开留白轻点时出现，屏蔽表单、控件、正文、拖拽和完整写作台', async (t) => {
  const nodes = []
  let target = 'body'
  let selected = ''
  let time = 500
  class Surface extends EventTarget {
    closest(selector) {
      return selector.split(', ').includes(target) ? this : null
    }
  }
  const doc = Object.assign(new Surface(), {
    documentElement: { dataset: {}, clientWidth: 360 },
    querySelectorAll: () => [],
    body: { append: (node) => nodes.push(node) },
    createElement: () => ({ style: { setProperty() {} }, addEventListener() {} }),
  })
  const location = new URL('https://example.test/')
  mockGlobals(t, {
    Element: Surface,
    document: doc,
    location,
    matchMedia: () => new EventTarget(),
    MutationObserver: class {
      observe() {}
    },
    innerHeight: 640,
    window: Object.assign(new EventTarget(), { setTimeout() {}, getSelection: () => selected }),
    cancelAnimationFrame() {},
    performance: { now: () => (time += 500) },
  })
  await import('../src/lib/motion.ts')
  function tap(tag, dx = 0, cancel = false) {
    target = tag
    const params = { button: 0, pointerId: 1, isPrimary: true, clientX: 2, clientY: 2 }
    doc.dispatchEvent(Object.assign(new Event('pointerdown'), params))
    if (cancel) doc.dispatchEvent(new Event('pointercancel'))
    doc.dispatchEvent(Object.assign(new Event('pointerup'), params, { clientX: 2 + dx }))
  }
  for (const tag of [
    'form',
    'label',
    'textarea',
    'input',
    'button',
    'a',
    '[role="button"]',
    'code',
    'pre',
    'dialog',
    'canvas',
    '.article',
  ])
    tap(tag)
  tap('body', 40)
  tap('body', 0, true)
  selected = '选区'
  tap('body')
  selected = ''
  location.pathname = '/studio/'
  tap('body')
  assert.equal(nodes.length, 0)
  location.pathname = '/guestbook/'
  tap('body')
  assert.equal(nodes.length, 3)
  assert.match(nodes[0].className, /click-word/)
  assert.ok(parseFloat(nodes[0].style.left) >= 45 && parseFloat(nodes[0].style.top) >= 60)
})

test('Kumo 打字标点随前字，保留原句与连续标点，结束后为单一文本节点', async (t) => {
  for (const line of [
    ...site.dialogue,
    ...Array.from({ length: 24 }, (_, h) => greeting(h)),
    '「听……风！」',
  ]) {
    const units = dialogueUnits(line)
    assert.equal(units.join(''), line)
    assert.equal(
      units.some((unit) => /^[。！？，、；：…」》”）]/u.test(unit)),
      false,
    )
  }
  const root = { dataset: { particles: 'on' } }
  mockGlobals(t, {
    document: Object.assign(new EventTarget(), { documentElement: root }),
    MutationObserver: class {
      observe() {}
    },
    window: { setInterval: () => 0 },
  })
  const view = mount(AvgDialogueBox)
  await view.flush()
  const line = () => view.find((node) => node.props.className === 'type-line').children
  assert.equal(typeof line(), 'string')
  document.dispatchEvent(new Event('kumoma:kumo-tap'))
  const typing = line()
  assert.ok(Array.isArray(typing))
  assert.equal(typeof line(), 'string')
})

test('游戏各入口使用同一个作品全名，保留原始 slug 和非游戏作品名', () => {
  const game = projects.find((p) => p.slug === 'xiaohutao')
  assert.equal(projectTitle(game), '小胡桃 · 秋日拾果记')
  assert.equal(demoProps(game).name, projectTitle(game))
  assert.equal(game.play, '/demos/xiaohutao/index.html')
  for (const p of projects.filter((p) => p.kind !== 'game')) assert.equal(projectTitle(p), p.name)
})
