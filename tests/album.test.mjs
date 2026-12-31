import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { achievements, achievementKey, keepsakes, publicAchievements } from '../src/config/achievements.ts'
import { readBookmark, removeBookmark, saveBookmark, watchBookmark } from '../src/lib/bookmark.ts'
import { mockGlobals } from './helpers/components.mjs'

const { badges, notify, unlock } = await import('../src/lib/feedback.ts')

function setup(t, pathname = '/') {
  const local = new Map()
  const session = new Map()
  const store = (data) => ({
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: (key) => data.delete(key),
  })
  mockGlobals(t, {
    document: Object.assign(new EventTarget(), { documentElement: { dataset: {} } }),
    window: new EventTarget(),
    location: { pathname },
    localStorage: store(local),
    sessionStorage: store(session),
  })
  return { local, session }
}

// 执行组件实际的页面挂载脚本。换页后原 DOM 和订阅都应失效。
function mountScript(component, bindings) {
  const file = readFileSync('src/components/' + component + '.astro', 'utf8')
  const source = file.match(/<script>([\s\S]+?)<\/script>/)[1].replace(/^\s*import .*$/gm, '')
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
  })
  const page = new AbortController()
  runInNewContext(outputText, { document, window, onPage: (fn) => fn(page.signal), ...bindings })
  return () => page.abort()
}

test('银杏手账继承旧六枚成就，同步新解锁与其他标签的进度，移除右页书签后焦点回到博客入口', (t) => {
  const { local } = setup(t, '/about/')
  const ids = ['arrival', 'wind', 'night', 'signal', 'light', 'knock']
  assert.equal(achievementKey, 'kumoma-achievements')
  assert.deepEqual(publicAchievements.map((a) => a.id), ids)
  assert.deepEqual(achievements.map((a) => a.id), [...ids, 'slacker'])
  assert.deepEqual(ids.map((id) => keepsakes[id].name), ['窗框小印', '对话笺', '灯下剪影', '小信封', '卡带票根', '星星罐'])
  assert.equal(new Set(ids.map((id) => keepsakes[id].quote)).size, 6)

  const old = JSON.stringify(['night', 'knock', 'signal', 'night', 'unknown'])
  local.set(achievementKey, old)
  const earned = new Set()
  const items = [...ids, 'slacker'].map((id) => ({
    dataset: { badge: id },
    classList: { toggle: (_, enabled) => (enabled ? earned.add(id) : earned.delete(id)) },
  }))
  const remove = new EventTarget()
  const open = { removeAttribute(key) { delete this[key] } }
  const title = {}, heading = {}, count = {}, secret = {}
  const empty = { querySelector: () => ({ focus: () => { empty.focused = true } }) }
  const selectors = {
    '.badge-count b': count,
    '[data-secret-count]': secret,
    '[data-bookmark-empty]': empty,
    '[data-bookmark-open]': open,
    '[data-bookmark-remove]': remove,
    '[data-bookmark-title]': title,
    '[data-bookmark-heading]': heading,
  }
  const querySelector = (key) => selectors[key]
  const card = { querySelector }
  selectors['[data-bookmark-card]'] = card
  document.querySelector = () => ({ querySelector, querySelectorAll: () => items })
  const leave = mountScript('bento/BadgeCabinet', { achievementKey, badges, notify, removeBookmark, watchBookmark })
  assert.deepEqual([...earned], ['night', 'signal', 'knock'])
  assert.equal(count.textContent, '3')
  assert.equal(local.get(achievementKey), old)
  unlock('arrival')
  unlock('wind')
  assert.equal(count.textContent, '5')
  local.set(achievementKey, JSON.stringify(ids))
  window.dispatchEvent(Object.assign(new Event('storage'), { key: achievementKey }))
  assert.equal(count.textContent, '6')
  assert.deepEqual([...earned].sort(), [...ids].sort())
  assert.equal(secret.hidden, true)
  unlock('slacker')
  assert.equal(secret.hidden, false)
  assert.equal(count.textContent, '6')
  assert.ok(earned.has('slacker'))
  assert.deepEqual(JSON.parse(local.get(achievementKey)).sort(), [...ids, 'slacker'].sort())
  assert.equal(empty.hidden, false)
  const bookmark = {
    slug: 'rust-2c4g', title: '小服务器部署', href: '/blog/rust-2c4g/#部署',
    headingId: '部署', headingText: '部署', savedAt: 123,
  }
  saveBookmark(bookmark)
  assert.equal(empty.hidden, true)
  assert.equal(card.hidden, false)
  assert.equal(title.textContent, bookmark.title)
  assert.equal(heading.textContent, '接着读「部署」')
  assert.equal(open.href, bookmark.href)
  remove.dispatchEvent(new Event('click'))
  assert.equal(readBookmark(), null)
  assert.equal(card.hidden, true)
  assert.equal(open.href, undefined)
  assert.ok(empty.focused)
  leave()
  saveBookmark(bookmark)
  remove.dispatchEvent(new Event('click'))
  assert.equal(card.hidden, true)
  assert.deepEqual(readBookmark(), bookmark)
})

test('首页拾叶连点只传递一次，动效关闭时立即回顶，换页解绑', async (t) => {
  setup(t)
  const { pickUpLeaf, watchLeafRelay } = await import('../src/lib/leafRelay.ts?home')
  const leaf = new EventTarget()
  const moves = []
  let relays = 0
  let replies = 0
  window.scrollTo = ({ top, behavior }) => moves.push([top, behavior])
  document.querySelector = (s) => (s === '[data-leaf-relay]' ? leaf : null)
  document.addEventListener('kumoma:leaf-relay', () => relays++)
  const leave = mountScript('layout/Footer', { pickUpLeaf })
  const stop = watchLeafRelay(() => replies++)
  leaf.dispatchEvent(new Event('click'))
  document.documentElement.dataset.particles = 'off'
  leaf.dispatchEvent(new Event('click'))
  stop()
  leave()
  leaf.dispatchEvent(new Event('click'))
  assert.equal(relays, 1)
  assert.equal(replies, 1)
  assert.deepEqual(moves, [[0, 'smooth'], [0, 'instant']])
})

test('内页拾叶只暂存，刷新回首页后消费一次并清除，重进首页也不重播', async (t) => {
  const { session, local } = setup(t, '/blog/')
  const inside = await import('../src/lib/leafRelay.ts?inside')
  let replies = 0
  let events = 0
  document.addEventListener('kumoma:leaf-relay', () => events++)
  inside.pickUpLeaf()
  inside.pickUpLeaf()
  assert.equal(events, 0)
  assert.deepEqual([...session], [['kumoma-leaf-relay', '1']])
  location.pathname = '/'
  for (const key of ['return', 'again']) {
    const home = await import('../src/lib/leafRelay.ts?' + key)
    const stop = home.watchLeafRelay(() => replies++)
    home.pickUpLeaf()
    stop()
    assert.equal(replies, 1)
    assert.equal(session.has('kumoma-leaf-relay'), false)
    assert.equal(local.size, 0)
  }
})

test('会话存储禁用时，Kumo 延迟挂载仍能收到同一文档的叶签，原监听不会复用', async (t) => {
  setup(t)
  const { pickUpLeaf, watchLeafRelay } = await import('../src/lib/leafRelay.ts?blocked')
  const denied = () => { throw new Error('存储被禁用') }
  globalThis.sessionStorage = { getItem: denied, setItem: denied, removeItem: denied }
  const replies = []
  const stop = watchLeafRelay(() => replies.push('旧页面'))
  stop()
  pickUpLeaf()
  const unmount = watchLeafRelay(() => replies.push('本页'))
  pickUpLeaf()
  unmount()
  assert.deepEqual(replies, ['本页'])
})
