import assert from 'node:assert/strict'
import test from 'node:test'
import { achievements, keepsakes } from '../src/config/achievements.ts'
import { nutInvitation, openEasterGame } from '../src/lib/easterGame.ts'
import { answers } from '../src/lib/greetings.ts'
import { projects } from '../src/config/projects.ts'
import { mockGlobals, mount, text } from './helpers/components.mjs'
import { unmount } from './helpers/draft-hooks.mjs'

const { default: Dialogue } = await import('../src/components/bento/AvgDialogueBox.tsx')
const { default: EasterGame } = await import('../src/components/works/EasterGameModal.tsx')
const { ConsoleDialog } = await import('../src/components/works/PlayableConsoleModal.tsx')
const { watchAchievements } = await import('../src/lib/feedback.ts')

function scene(t) {
  const saved = new Map()
  const timers = new Set()
  const doc = Object.assign(new EventTarget(), {
    documentElement: { dataset: { particles: 'off' } },
    body: { dataset: {} },
    querySelector: () => null,
  })
  t.after(unmount)
  mockGlobals(t, {
    document: doc,
    localStorage: { getItem: (k) => saved.get(k), setItem: (k, v) => saved.set(k, v) },
    sessionStorage: { getItem: () => null },
    MutationObserver: class {
      observe() {}
      disconnect() {}
    },
    window: Object.assign(new EventTarget(), {
      setInterval() {},
      setTimeout(fn) {
        timers.add(fn)
        return fn
      },
    }),
    clearTimeout: (fn) => timers.delete(fn),
  })
  return {
    saved,
    timers,
    tick() {
      for (const fn of [...timers]) if (timers.delete(fn)) fn()
    },
  }
}

test('Kumo 没有可试玩作品时推荐在线主推，眨眼彩蛋独立触发，不冒充正式作品', async (t) => {
  const { saved } = scene(t)
  document.querySelector = (s) =>
    s === '.game[data-has-playable]' ? { dataset: { hasPlayable: 'false' } } : null
  mockGlobals(t, {
    fetch: async () => Response.json({
      items: [{ slug: 'cloud', name: '云间' }],
      featured_slug: 'cloud',
      hidden_static_slugs: projects.map((p) => p.slug),
    }),
  })
  let opens = 0
  document.addEventListener('kumoma:open-easter-game', () => opens++)
  const view = mount(Dialogue)
  await view.flush()
  view.button('问问 Kumo').onClick()
  await view.flush()
  assert.equal(view.button('想玩一会'), undefined)
  view.button('有什么推荐作品').onClick()
  view.draw()
  await view.flush()
  assert.ok(text(view.draw()).includes('《云间》'))
  assert.equal(view.find((n) => n.type === 'a').href, '/works/view/?slug=cloud')
  view.button('今天想摸鱼一下……').onClick()
  assert.equal(view.draw().props['data-expression'], 'wink')
  assert.ok(text(view.draw()).includes(answers.break.text))
  assert.equal(view.find((n) => n.type === 'a'), undefined)
  assert.equal(opens, 0)
  view.button('开始摸鱼').onClick()
  assert.equal(opens, 1)
  assert.ok(!saved.has('kumoma-achievements'))
})

test('页脚邀请逗两次或献果即出现，定时消失，换页后取消计时与点击监听', (t) => {
  const { tick, timers } = scene(t)
  const button = Object.assign(new EventTarget(), {
    setAttribute(key, value) { this[key] = value },
    removeAttribute(key) { delete this[key] },
  })
  let opens = 0
  document.addEventListener('kumoma:open-easter-game', () => opens++)
  for (const gift of [false, true]) {
    const page = new AbortController()
    const invite = nutInvitation(button, page.signal)
    if (!gift) {
      invite(false)
      assert.equal(button['data-offered'], undefined)
    }
    invite(gift)
    assert.equal(button['data-offered'], '')
    tick()
    assert.equal(button['data-offered'], undefined)
    invite(false)
    button.dispatchEvent(new Event('click'))
    page.abort()
    assert.equal(timers.size, 0)
    button.dispatchEvent(new Event('click'))
  }
  assert.equal(opens, 2)
})

test('只在收到事件后打开试玩，兼容水合前点击，重复唤起去重并在关窗后显示隐藏成就', async (t) => {
  const { saved, tick } = scene(t)
  const badge = achievements.find((a) => a.id === 'slacker')
  assert.equal(badge.hidden, true)
  assert.equal(badge.name, '秋日摸鱼专家')
  assert.deepEqual(keepsakes.slacker, { name: '秋日胡桃印', quote: '偶尔偷个懒，也能捡到秋天呢。' })
  const shown = []
  watchAchievements((notice) => {
    shown.push(notice)
    return () => shown.pop()
  })
  const first = mount(EasterGame)
  assert.equal(await first.flush(), null)
  assert.equal(saved.size, 0)
  unmount()
  openEasterGame()
  assert.equal(document.body.dataset.easterRequest, 'true')
  const view = mount(EasterGame)
  assert.equal(document.body.dataset.easterRequest, undefined)
  const modal = await view.flush()
  assert.equal(modal.type, ConsoleDialog)
  document.querySelector = () => ({ open: true })
  const light = achievements.find((a) => a.id === 'light')
  document.dispatchEvent(new CustomEvent('kumoma:achievement', { detail: light }))
  assert.equal(modal.props.game.play, '/demos/xiaohutao/index.html')
  assert.equal(modal.props.game.controls.length, 4)
  assert.deepEqual(JSON.parse(saved.get('kumoma-achievements')), ['slacker'])
  tick()
  assert.equal(shown.length, 0)
  modal.props.close()
  document.querySelector = () => null
  assert.equal(view.draw(), null)
  document.dispatchEvent(new Event('kumoma:dialog'))
  tick()
  assert.equal(shown.length, 1)
  assert.equal(shown[0].secret, true)
  assert.match(shown[0].detail, /秋日摸鱼专家/)
  document.dispatchEvent(new Event('kumoma:open-easter-game'))
  assert.equal((await view.flush()).type, ConsoleDialog)
  tick()
  assert.equal(shown.length, 1)
})
