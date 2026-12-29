import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mockGlobals, mount, text, walk } from './helpers/components.mjs'
import { unmount } from './helpers/draft-hooks.mjs'
import { site } from '../src/config/site.ts'
import { projects } from '../src/config/projects.ts'
import {
  answers,
  askGreeting,
  expressions,
  greeting,
  secretLine,
  visitGreeting,
} from '../src/lib/greetings.ts'
import { publicJournal, shareLatestPost, watchLatestPost } from '../src/lib/latestPost.ts'
import { saveBookmark, removeBookmark } from '../src/lib/bookmark.ts'

const { default: Dialogue } = await import('../src/components/bento/AvgDialogueBox.tsx')
const { default: Journal } = await import('../src/components/blog/JournalList.tsx')
const local = { title: '静态手记', href: '/blog/first/', slug: 'first', timestamp: 1 }
const bookmark = {
  title: '小节所在的那一篇',
  slug: 'first',
  headingId: 'leaf',
  headingText: '一枚叶签',
  href: '/blog/first/#leaf',
  savedAt: 100,
}
const online = {
  status: 'published',
  title: '新的手记',
  slug: '新的手记',
  created_at: '2026-12-20T03:00:00Z',
  related_projects: [],
  word_count: 90,
}

function scene(t) {
  const saved = new Map()
  const root = { dataset: { particles: 'off', theme: 'light' } }
  const timers = new Map()
  let tick = 100,
    observe,
    count = 0
  const doc = Object.assign(new EventTarget(), { documentElement: root })
  t.after(unmount)
  mockGlobals(t, {
    document: doc,
    window: Object.assign(new EventTarget(), {
      setInterval(fn, ms) {
        timers.set(++count, { fn, ms })
        return count
      },
    }),
    clearInterval: (id) => timers.delete(id),
    localStorage: {
      getItem: (key) => saved.get(key) ?? null,
      setItem: (key, value) => saved.set(key, value),
      removeItem: (key) => saved.delete(key),
    },
    sessionStorage: { getItem: () => null },
    performance: { now: () => tick },
    MutationObserver: class {
      constructor(fn) {
        observe = fn
      }
      observe() {}
      disconnect() {}
    },
  })
  return {
    saved,
    timers,
    root,
    theme: (value) => {
      root.dataset.theme = value
      observe()
    },
    tap: (ms = 50) => {
      tick += ms
      doc.dispatchEvent(new Event('kumoma:kumo-tap'))
    },
    reward: (id) => doc.dispatchEvent(new CustomEvent('kumoma:achievement', { detail: { id } })),
  }
}

const image = (view) => view.find((n) => n.type === 'img')
const toggle = (view) => view.find((n) => n.props.className === 'ask-kumo')
const links = (view) =>
  walk(view.draw())
    .filter((n) => n.type === 'a')
    .map((n) => n.props.href)

test('七种头像均有实际 WebP，初始有书签和自动成就仍只渲染原图，坏图回退', async (t) => {
  const api = scene(t)
  assert.equal(Object.keys(expressions).length, 7)
  assert.equal(new Set(Object.values(expressions)).size, 7)
  for (const src of Object.values(expressions)) assert.ok(existsSync('public' + src), src)
  saveBookmark(bookmark)
  const view = mount(() => Dialogue({ latestPost: local }))
  await view.flush()
  api.reward('arrival')
  assert.deepEqual(
    walk(view.draw())
      .filter((n) => n.type === 'img')
      .map((n) => n.props.src),
    [site.avatar],
  )
  toggle(view).onClick()
  view.button('最近写了什么').onClick()
  assert.equal(image(view).src, expressions.reading)
  image(view).onError()
  assert.equal(image(view).src, site.avatar)
  assert.deepEqual(links(view), [local.href])
})

test('同一轮话题可切换四分支，本机移除书签以后立即清除链接和选项', async (t) => {
  scene(t)
  mockGlobals(t, { fetch: async () => Response.json({ items: [], hidden_static_slugs: [] }) })
  const view = mount(() => Dialogue({ latestPost: local }))
  await view.flush()
  toggle(view).onClick()
  assert.equal(toggle(view)['aria-expanded'], true)
  assert.equal(view.button('接着上次读'), undefined)
  view.button('想玩一会').onClick()
  view.draw()
  await view.flush()
  assert.equal(image(view).src, expressions.wink)
  assert.ok(text(view.draw()).includes(answers.play.text))
  assert.ok(links(view).includes('/works/xiaohutao/'))
  view.button('最近写了什么').onClick()
  assert.deepEqual(links(view), [local.href])
  saveBookmark(bookmark)
  assert.equal(image(view).src, expressions.reading)
  view.button('接着上次读').onClick()
  assert.equal(image(view).src, expressions.happy)
  assert.deepEqual(links(view), [bookmark.href])
  assert.ok(text(view.draw()).includes(bookmark.headingText))
  removeBookmark()
  await view.flush()
  assert.deepEqual(links(view), [])
  assert.equal(view.button('接着上次读'), undefined)
  view.button('随便聊聊').onClick()
  assert.equal(toggle(view)['aria-expanded'], false)
  assert.equal(image(view).src, expressions.default)
  assert.ok(site.dialogue.some((line) => text(view.draw()).includes(line)))
})

test('头像与舞台共用 950ms 计数，三连击吐槽、五连击惊喜，夜间和特殊回应不被奖励覆盖', async (t) => {
  const api = scene(t)
  const view = mount(Dialogue)
  await view.flush()
  api.tap()
  api.tap()
  api.tap(951)
  assert.equal(image(view).src, expressions.wink)
  const portrait = () => view.find((n) => n.props.className === 'portrait').onClick()
  portrait()
  api.tap()
  assert.equal(image(view).src, expressions.pout)
  api.tap()
  portrait()
  api.reward('signal')
  assert.equal(image(view).src, expressions.surprised)
  assert.ok(text(view.draw()).includes(secretLine))
  assert.deepEqual(JSON.parse(api.saved.get('kumoma-achievements')), ['knock'])
  api.theme('dark')
  api.reward('night')
  assert.equal(image(view).src, expressions.cozy)
})

test('问问 Kumo 暂停轮换，Esc 回焦，键盘焦点和鼠标悬停时不轮换', async (t) => {
  const { timers } = scene(t)
  const view = mount(Dialogue)
  await view.flush()
  assert.equal([...timers.values()][0].ms, 15000)
  let focus = 0
  toggle(view).ref.current = {
    focus() {
      focus++
    },
  }
  toggle(view).onClick()
  await view.flush()
  assert.equal(timers.size, 0)
  view.draw().props.onKeyDown({ key: 'Escape', preventDefault() {}, stopPropagation() {} })
  assert.equal(toggle(view)['aria-expanded'], false)
  assert.equal(focus, 1)
  view.draw().props.onPointerEnter({ pointerType: 'mouse' })
  await view.flush()
  assert.equal(timers.size, 0)
  view.draw().props.onPointerLeave()
  view.draw().props.onFocus()
  await view.flush()
  assert.equal(timers.size, 0)
  view.draw().props.onBlur({ currentTarget: { contains: () => false } })
  await view.flush()
  assert.equal(timers.size, 1)
})

test('档案柜只请求公开列表一次，过滤草稿和无效路径，跨岛只传标题和站内链接', async (t) => {
  scene(t)
  const calls = []
  const invalid = [
    { ...online, slug: local.slug, title: '同名草稿', status: 'draft' },
    { ...online, slug: 'private', title: '尚未公开', status: undefined },
    { ...online, slug: '../studio/' },
  ]
  assert.deepEqual(publicJournal([local], invalid), [local])
  const events = []
  document.addEventListener('kumoma:latest-post', (e) => events.push(e.detail))
  mockGlobals(t, {
    fetch: async (path) => {
      calls.push(path)
      return Response.json([...invalid, online])
    },
  })
  const view = mount(() => Journal({ posts: [local] }))
  await view.flush()
  assert.deepEqual(calls, ['/api/posts'])
  assert.deepEqual(events, [
    { title: online.title, href: '/blog/read/?slug=' + encodeURIComponent(online.slug) },
  ])
  assert.deepEqual(
    view.draw().props.posts.map((p) => p.title),
    [online.title, local.title],
  )
  const after = []
  const stop = watchLatestPost((value) => after.push(value))
  assert.deepEqual(after, events)
  stop()
})

test('Kumo 先挂载时也能原位换成在线手记，不额外请求，无可推荐文章时回普通台词', async (t) => {
  scene(t)
  let calls = 0
  mockGlobals(t, {
    fetch: () => {
      calls++
      throw new Error('不应再次读取')
    },
  })
  const view = mount(Dialogue)
  await view.flush()
  toggle(view).onClick()
  view.button('最近写了什么').onClick()
  assert.ok(site.dialogue.some((line) => text(view.draw()).includes(line)))
  assert.deepEqual(links(view), [])
  const release = shareLatestPost(local)
  toggle(view).onClick()
  view.button('最近写了什么').onClick()
  assert.deepEqual(links(view), [local.href])
  const update = { title: online.title, href: '/blog/read/?slug=updated' }
  const clear = shareLatestPost(update)
  release()
  assert.deepEqual(links(view), [update.href])
  assert.equal(calls, 0)
  clear()
})

test('QA-09 试玩作品随目录变化，隐藏、主推切换、空目录和恢复试玩时台词与目标一致', async (t) => {
  scene(t)
  const initial = {
    items: [{ name: '银杏相册', slug: 'album' }, { name: '光影', slug: 'game' }],
    hidden_static_slugs: projects.map((item) => item.slug), featured_slug: 'album',
  }
  let data = initial
  const calls = []
  mockGlobals(t, { fetch: async (path) => {
    calls.push(path)
    return Response.json(data)
  } })
  const view = mount(() => Dialogue({ latestPost: local }))
  await view.flush()
  toggle(view).onClick()
  const choose = async () => {
    view.button('想玩一会').onClick()
    view.draw()
    await view.flush()
  }
  const switchBack = () => {
    view.button('最近写了什么').onClick()
    view.draw()
  }
  await choose()
  assert.deepEqual(links(view), ['/works/view/?slug=album'])
  assert.match(text(view.draw()), /银杏相册.*去看看主推作品/)
  switchBack()
  data = { ...initial, featured_slug: 'game' }
  await choose()
  assert.deepEqual(links(view), ['/works/view/?slug=game'])
  assert.match(text(view.draw()), /光影/)
  switchBack()
  data = { ...initial, items: [] }
  await choose()
  assert.deepEqual(links(view), ['/works/'])
  assert.doesNotMatch(text(view.draw()), /胡桃/)
  switchBack()
  data = { ...initial, hidden_static_slugs: [] }
  await choose()
  assert.deepEqual(links(view), ['/demos/xiaohutao/index.html', '/works/xiaohutao/'])
  assert.deepEqual(calls, Array(4).fill('/api/works'))
})

test('QA-09 作品目录读取失败不暴露已隐藏的模板试玩入口', async (t) => {
  scene(t)
  mockGlobals(t, { fetch: async () => Response.json({}, { status: 503 }) })
  const view = mount(() => Dialogue())
  await view.flush()
  toggle(view).onClick()
  view.button('想玩一会').onClick()
  view.draw()
  await view.flush()
  assert.deepEqual(links(view), ['/works/'])
})

test('P2 目录临时离线时 Kumo 仍能引导试玩首页实际展示的静态卡带', async (t) => {
  scene(t)
  document.querySelector = (s) => s === '.game-info[data-work="xiaohutao"] button.primary' ? {} : null
  mockGlobals(t, { fetch: async () => Response.json({}, { status: 503 }) })
  const view = mount(() => Dialogue())
  await view.flush()
  toggle(view).onClick()
  view.button('想玩一会').onClick()
  view.draw()
  await view.flush()
  assert.deepEqual(links(view), ['/demos/xiaohutao/index.html', '/works/xiaohutao/'])
})

test('仅跨日回访时欢迎一次，受限存储回退，深夜和节日交互才选择特别头像', (t) => {
  const { saved } = scene(t)
  const date = (day, hour) => new Date(2026, 0, day, hour)
  assert.equal(visitGreeting(date(1, 23)), greeting(23))
  assert.match(visitGreeting(date(2, 0)), /又来/)
  assert.equal(visitGreeting(date(2, 12)), greeting(12))
  assert.equal(saved.get('kumoma-last-visit'), '2026-01-02')
  for (const h of [23, 0, 4]) assert.equal(askGreeting(date(2, h)).face, 'cozy')
  for (const h of [5, 22]) assert.equal(askGreeting(date(2, h)).face, 'default')
  assert.equal(askGreeting(date(1, 9)).face, 'happy')
  mockGlobals(t, {
    localStorage: {
      getItem: () => {
        throw new Error('blocked')
      },
    },
  })
  assert.equal(visitGreeting(date(3, 14)), greeting(14))
})
