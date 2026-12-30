import test from 'node:test'
import assert from 'node:assert/strict'
import { mockGlobals, mount, text } from './helpers/components.mjs'
import { unmount } from './helpers/draft-hooks.mjs'
import { readBookmark, saveBookmark } from '../src/lib/bookmark.ts'
import { publicJournal } from '../src/lib/latestPost.ts'

const { default: Contents } = await import('../src/components/blog/Contents.tsx')
const { default: OnlineReader } = await import('../src/components/blog/OnlineReader.tsx')
const { default: JournalList } = await import('../src/components/blog/JournalList.tsx')
const { default: SearchModal } = await import('../src/components/layout/SearchModal.tsx')

const article = { slug: 'tea', title: '茶室手记' }
const mark = { ...article, href: '/blog/read/?slug=tea', savedAt: 123 }

function setup(t, nodes = {}) {
  const storage = new Map()
  t.after(unmount)
  mockGlobals(t, {
    window: Object.assign(new EventTarget(), { scrollY: 250 }),
    document: Object.assign(new EventTarget(), {
      documentElement: { scrollPaddingTop: '110px' },
      getElementById: (id) => nodes[id] ?? null,
    }),
    getComputedStyle: (node) => node,
    location: { hash: '', search: '?slug=tea' },
    matchMedia: () => Object.assign(new EventTarget(), { matches: false }),
    localStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: (key) => storage.delete(key),
    },
    HTMLDetailsElement: class {
      open = false
    },
  })
}

function heading(top, parentElement = null) {
  return {
    parentElement,
    top,
    getBoundingClientRect() {
      return { top: this.top }
    },
    getClientRects: () => [{}],
    checkVisibility: () => true,
    scrollIntoView() {},
  }
}

function contents(nodes, online = false) {
  const items = Object.keys(nodes).map((id) => ({ id, text: id }))
  return mount(() => Contents({ article, items, online }))
}

function current(view) {
  return view.find((n) => n.props['aria-current'] === 'location')?.href
}

test('R1 折叠内容、无布局和不可见标题不抢占书签，直接 summary 标题仍能高亮', (t) => {
  const nodes = {}
  setup(t, nodes)
  const fold = new HTMLDetailsElement()
  const summary = { tagName: 'SUMMARY', parentElement: fold }
  nodes.intro = heading(-140)
  nodes.summary = heading(-10, summary)
  nodes.folded = heading(0, fold)
  nodes.hidden = { ...heading(10), checkVisibility: () => false }
  nodes.empty = { ...heading(70), getClientRects: () => [] }
  const view = contents(nodes)
  assert.equal(current(view), '#summary')
  view.button('夹入书签').onClick()
  assert.equal(readBookmark().headingId, 'summary')
  assert.equal(fold.open, false)
  fold.open = true
  document.dispatchEvent(new Event('toggle'))
  assert.equal(current(view), '#folded')
})

test('R1 进入静态文章、切换 hash 和点击目录都先展开各层 details 再定位', (t) => {
  const nodes = {}
  setup(t, nodes)
  const outer = new HTMLDetailsElement()
  const inner = Object.assign(new HTMLDetailsElement(), { parentElement: outer })
  nodes.intro = heading(-10)
  nodes.细节 = heading(110, inner)
  const states = []
  nodes.细节.scrollIntoView = () => states.push([outer.open, inner.open])
  location.hash = '#' + encodeURIComponent('细节')
  const view = contents(nodes)
  assert.equal(current(view), '#细节')
  outer.open = inner.open = false
  window.dispatchEvent(new Event('hashchange'))
  outer.open = inner.open = false
  view.find((n) => n.type === 'a' && n.props.href === '#细节').onClick({})
  assert.deepEqual(states, [
    [true, true],
    [true, true],
    [true, true],
  ])
})

test('R2 平滑定位与相邻 h2/h3 共用高亮和书签，按动态顶栏与工具条校正', (t) => {
  const nodes = { start: heading(-45), target: heading(650), sub: heading(723) }
  setup(t, nodes)
  const view = contents(nodes, true)
  assert.equal(current(view), '#start')
  const link = view.find((n) => n.props.href === '#target')
  link.onClick({})
  location.hash = link.href
  window.dispatchEvent(new Event('scroll'))
  assert.equal(current(view), location.hash)
  view.button('夹入书签').onClick()
  assert.equal(readBookmark().headingId, 'target')
  view.button('已夹书签').onClick()
  nodes.target.top = 110
  nodes.sub.top = 183
  window.dispatchEvent(new Event('scrollend'))
  assert.equal(current(view), location.hash)
  view.button('夹入书签').onClick()
  assert.equal(readBookmark().href, '/blog/read/?slug=tea#target')
  nodes.sub.top = 120
  window.dispatchEvent(new Event('scroll'))
  assert.equal(current(view), location.hash)
  nodes.target.top = 47
  document.documentElement.scrollPaddingTop = '82px'
  window.dispatchEvent(new Event('resize'))
  assert.equal(current(view), '#target')
  nodes.start.scrollMarginTop = '44px'
  window.dispatchEvent(new Event('resize'))
  assert.equal(current(view), '#sub')
  // 360px 实测按钮聚焦把目标从 y=126 带到约 y=146。
  nodes.target.top = 146
  nodes.sub.top = 219
  link.onClick({})
  window.dispatchEvent(new Event('scrollend'))
  assert.equal(current(view), '#target')
  view.button('已夹书签').onClick()
  view.button('夹入书签').onClick()
  assert.equal(readBookmark().headingId, 'target')
})

test('R3 在线搜索慢载、503 和网络异常均保留本地命中，重试成功后才允许报无结果', async (t) => {
  setup(t)
  const requests = []
  const slow = Promise.withResolvers()
  let attempts = 0
  mockGlobals(t, {
    fetch: async (path) => {
      requests.push(path)
      if (path === '/api/works' || path === '/api/assets') return Response.json({ items: [] })
      if (path === '/search-index.json')
        return Response.json([{ title: '本地茶室', href: '/blog/local/', keywords: '茶', type: '博客' }])
      attempts++
      if (attempts === 1) return slow.promise
      if (attempts === 2) throw new TypeError('offline')
      return Response.json([{ ...article, tags: [] }])
    },
  })
  const view = mount(SearchModal)
  const search = (value) => view.find((n) => n.type === 'input').onChange({ target: { value } })
  view.find((n) => n.props.className?.includes('search-trigger')).onClick()
  search('茶室手记')
  await view.flush()
  assert.match(text(view.draw()), /正在同步在线文章/)
  assert.doesNotMatch(text(view.draw()), /没有匹配项/)
  slow.resolve(Response.json({ detail: '稍后重试' }, { status: 503 }))
  await view.flush()
  assert.match(text(view.draw()), /在线文章暂不可用/)
  assert.doesNotMatch(text(view.draw()), /没有匹配项/)
  search('茶室')
  assert.match(text(view.draw()), /本地茶室/)
  view.button('重试').onClick()
  await view.flush()
  assert.match(text(view.draw()), /在线文章暂不可用/)
  assert.match(text(view.draw()), /本地茶室/)
  view.button('重试').onClick()
  await view.flush()
  assert.match(text(view.draw()), /茶室手记/)
  assert.doesNotMatch(text(view.draw()), /暂不可用|正在同步/)
  search('绝无此篇')
  assert.match(text(view.draw()), /没有匹配项/)
  assert.equal(attempts, 3)
  assert.equal(requests.filter((url) => url === '/search-index.json').length, 1)
})

async function readOnline() {
  const view = mount(() => OnlineReader({ posts: [] }))
  await view.flush()
  await view.flush()
  return view
}

test('在线阅读器在目录就绪后才允许双向宽屏，复制地址不携带预览参数', async (t) => {
  setup(t)
  location.search += '&preview=studio&other=1'
  const post = { ...article, status: 'published', style_preset: 'paper', content_md: '## 茶',
    tags: [], category: '其他', created_at: '2026-12-01', related_projects: [], liked: true, likes: 8 }
  mockGlobals(t, { fetch: async () => Response.json(post) })
  const view = await readOnline()
  const toolbar = () => view.find((n) => n.type?.name === 'ArticleTopbar')
  const grid = () => view.find((n) => n.props.className === 'article-grid')
  assert.equal(toolbar().hasToc, false)
  view.find((n) => typeof n.props.headings === 'function').headings([{ title: '茶', depth: 2 }])
  assert.equal(toolbar().hasToc, true)
  assert.equal(grid()['data-wide'], false)
  toolbar().toggle()
  assert.equal(grid()['data-wide'], true)
  assert.equal(toolbar().wide, true)
  toolbar().toggle()
  assert.equal(grid()['data-wide'], false)
  assert.equal(view.find((n) => n.type?.name === 'ArticleLicense').href, '/blog/read/?slug=tea')
  assert.equal(view.find((n) => n.type?.name === 'Conversation').initialLiked, true)
})

test('R4 404 仅提示手动移除当前稿的书签，其他标签更换后旧按钮不能删除新书签', async (t) => {
  setup(t)
  saveBookmark(mark)
  mockGlobals(t, { fetch: async () => Response.json({ detail: '文章不存在' }, { status: 404 }) })
  const view = await readOnline()
  const remove = () => view.button('移除本机书签')
  const old = remove()
  assert.deepEqual(readBookmark(), mark)
  saveBookmark({ ...mark, slug: 'other', href: '/blog/other/' })
  assert.equal(remove(), undefined)
  old.onClick()
  assert.equal(readBookmark().slug, 'other')
  saveBookmark(mark)
  remove().onClick()
  assert.equal(readBookmark(), null)
  assert.equal(remove(), undefined)
  assert.match(text(view.draw()), /已移除本机书签/)
})

test('R4 404 后重试时、503 与断网均不引导误删，旧状态不得残留', async (t) => {
  setup(t)
  saveBookmark(mark)
  let status = 404
  mockGlobals(t, {
    fetch: async () => {
      if (!status) throw new TypeError('offline')
      return Response.json({ detail: '不可用' }, { status })
    },
  })
  const view = await readOnline()
  assert.ok(view.button('移除本机书签'))
  for (status of [503, undefined]) {
    view.button('重试').onClick()
    assert.equal(view.button('移除本机书签'), undefined)
    await view.flush()
    assert.equal(view.button('移除本机书签'), undefined)
    assert.deepEqual(readBookmark(), mark)
  }
})

test('B2 首页、Kumo 和阅读器按首次发布时间排序展示，兼容旧接口并过滤无效日期', async (t) => {
  setup(t)
  const first = {
    ...article,
    status: 'published',
    created_at: '2022-01-01',
    published_at: '2026-12-31T16:10:00Z',
    content_md: '茶室正文',
    tags: [],
    related_projects: [],
    style_preset: 'paper',
    word_count: 4,
  }
  const old = { ...first, slug: 'old', title: '原稿', created_at: '2025-10-01', published_at: null }
  const invalid = { ...first, slug: 'invalid', published_at: '不可用' }
  const list = [old, invalid, first]
  assert.deepEqual(
    publicJournal([], list).map((p) => p.date),
    ['2027-01-01', '2025-10-01'],
  )
  mockGlobals(t, {
    fetch: async (path) => Response.json(path === '/api/posts' ? list : first),
  })
  const latest = []
  document.addEventListener('kumoma:latest-post', (event) => latest.push(event.detail.title))
  const home = mount(() => JournalList({ posts: [] }))
  await home.flush()
  assert.deepEqual(
    home.draw().props.posts.map((p) => p.slug),
    ['tea', 'old'],
  )
  assert.deepEqual(latest, ['茶室手记'])
  unmount()
  const reader = await readOnline()
  const date = reader.find((n) => n.type === 'time')
  assert.equal(date.dateTime, first.published_at)
  assert.equal(date.children, '2027-01-01')
})

for (const online of [false, true]) {
  test('E1 · ' + (online ? '在线' : '静态') + '目录点击精确扣除双重留白，滚动锁定章节，到位后扫光并释放', (t) => {
    const nodes = { first: heading(-100), next: heading(200), '测试 章': heading(850) }
    setup(t, nodes)
    const state = { index: 3 }
    const hashes = [], moves = [], delays = new Map()
    mockGlobals(t, {
      history: { state, replaceState(s, _, hash) { assert.equal(s, state); hashes.push(hash) } },
    })
    window.scrollTo = (value) => moves.push(value)
    window.setTimeout = (fn, delay) => { delays.set(delay, fn); return delay }
    window.innerHeight = 720
    document.documentElement.scrollHeight = 3600
    document.documentElement.dataset = { particles: 'on' }
    const target = nodes['测试 章']
    const box = new HTMLDetailsElement()
    Object.assign(target, {
      parentElement: box,
      scrollMarginTop: '38px',
      setAttribute(key) { this[key] = true },
      removeAttribute(key) { delete this[key] },
    })
    const view = contents(nodes, online)
    target.getBoundingClientRect = () => { assert.equal(box.open, true); return { top: target.top } }
    let cancelled = 0
    const link = () => view.find((n) => n.props.href === '#测试 章')
    link().onClick({ preventDefault: () => cancelled++ })
    assert.equal(cancelled, 1)
    assert.deepEqual(hashes, ['#' + encodeURIComponent('测试 章')])
    assert.deepEqual(moves, [{ top: 952, behavior: 'smooth' }])
    const staleDebounce = delays.get(180)
    window.scrollY = 560
    staleDebounce()
    nodes.next.top = 99
    target.top = 540
    window.dispatchEvent(new Event('scroll'))
    window.dispatchEvent(new Event('scrollend'))
    assert.equal(current(view), '#测试 章')
    assert.equal(target['data-heading-flash'], undefined)
    window.scrollY = 952
    target.top = 148
    if (online) delays.get(180)()
    else window.dispatchEvent(new Event('scrollend'))
    assert.equal(target['data-heading-flash'], true)
    delays.get(600)()
    assert.equal(target['data-heading-flash'], undefined)
    link().onClick({})
    assert.equal(moves.at(-1).behavior, 'smooth')
    assert.equal(target['data-heading-flash'], true)
    unmount()
    assert.equal(target['data-heading-flash'], undefined)
  })
}

test('E1 · 关特效、减少动态均瞬时定位，使用短文最大滚动值且不播放扫光', (t) => {
  const nodes = { last: heading(900) }
  setup(t, nodes)
  const moves = []
  window.scrollTo = (v) => { moves.push(v); window.scrollY = v.top }
  window.innerHeight = 800
  document.documentElement.scrollHeight = 1199
  document.documentElement.dataset = { particles: 'off' }
  const view = contents(nodes)
  const link = view.find((n) => n.props.href === '#last')
  link.onClick({})
  document.documentElement.dataset.particles = 'on'
  globalThis.matchMedia = (q) => ({ matches: q.includes('reduce') })
  link.onClick({})
  assert.deepEqual(moves, Array(2).fill({ top: 399, behavior: 'instant' }))
})
