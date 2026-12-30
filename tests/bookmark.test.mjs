import assert from 'node:assert/strict'
import test from 'node:test'
import { readBookmark, removeBookmark, saveBookmark, watchBookmark } from '../src/lib/bookmark.ts'
import { mockGlobals, mount, text } from './helpers/components.mjs'

const { default: Contents } = await import('../src/components/blog/Contents.tsx')
const { default: OnlineReader } = await import('../src/components/blog/OnlineReader.tsx')
const key = 'kumoma-bookmark'
const sample = { slug: 'rust-2c4g', title: '小服务器部署手记', href: '/blog/rust-2c4g/', savedAt: 12345 }

function setup(t) {
  const data = new Map()
  mockGlobals(t, {
    localStorage: {
      getItem: (k) => data.get(k) ?? null,
      setItem: (k, v) => data.set(k, v),
      removeItem: (k) => data.delete(k),
    },
    window: Object.assign(new EventTarget(), { scrollY: 0 }),
    document: new EventTarget(),
    location: { hash: '', search: '?slug=rust-2c4g' },
    matchMedia: () => Object.assign(new EventTarget(), { matches: true }),
  })
  return data
}

test('银杏书签只能指向与 slug 匹配的公开文章，拒绝损坏记录及额外私有字段', (t) => {
  const data = setup(t)
  for (const href of [
    'https://example.org/blog/rust-2c4g/',
    '//example.org/blog/rust-2c4g/',
    'javascript:alert(1)',
    '/studio/',
    '/blog/../studio/',
    '/blog/%2e%2e/studio/',
    '/blog/other/',
    '/blog/rust-2c4g/?token=test',
    '/blog/read/?slug=wrong',
    '/blog/read/?slug=rust-2c4g&slug=other',
    '/blog/read/?slug=rust-2c4g%2F..',
    '/blog/rust-2c4g/#other',
    '/blog/rust-2c4g/#first#second',
    '/blog/rust-2c4g/#%zz',
  ]) {
    assert.equal(saveBookmark({ ...sample, href }), false)
    data.set(key, JSON.stringify({ ...sample, href }))
    assert.equal(readBookmark(), null, href)
  }
  for (const item of [
    { title: ' ' },
    { slug: 'read', href: '/blog/read/' },
    { savedAt: 'bad' },
    { content_md: '私有字段' },
    { status: 'draft' },
    { headingId: '章节', href: sample.href + '#不匹配' },
    { headingText: '没有章节 ID' },
    { headingId: 'a/b', href: sample.href + '#a/b' },
  ]) {
    data.set(key, JSON.stringify({ ...sample, ...item }))
    assert.equal(readBookmark(), null)
  }
  for (const raw of ['null', '[]', 'broken!', '{', 'true']) {
    data.set(key, raw)
    assert.equal(readBookmark(), null)
  }
})

test('当前页同步、跨标签更新和清除只处理书签键，解绑后不再通知', (t) => {
  const data = setup(t)
  const calls = []
  const stop = watchBookmark((mark) => calls.push(mark?.title ?? null))
  const events = []
  document.addEventListener('kumoma:bookmark', (e) => events.push(e.detail))
  const storage = (key) =>
    window.dispatchEvent(Object.assign(new Event('storage'), { key, storageArea: localStorage }))
  assert.equal(saveBookmark(sample), true)
  assert.deepEqual([...data.keys()], [key])
  storage('kumoma-achievements')
  data.set(key, JSON.stringify({ ...sample, title: '另一页' }))
  storage(key)
  data.clear()
  storage(null)
  stop()
  removeBookmark()
  storage(key)
  assert.deepEqual(calls, [null, sample.title, '另一页', null])
  assert.deepEqual(events, [sample, null])
  assert.equal(data.size, 0)
})

test('文章按钮自愿保存文首或实时高亮的小节，点击已夹书签取消且不唤醒音乐', (t) => {
  const data = setup(t)
  const items = [
    { id: '开篇', text: '开篇' },
    { id: '开篇-2', text: '开篇' },
  ]
  document.getElementById = (id) => ({ getBoundingClientRect: () => ({ top: id === '开篇' ? -90 : 126 }) })
  const view = mount(() => Contents({ article: sample, items }))
  assert.equal(data.size, 0)
  assert.equal(view.button('夹入书签')['data-music-control'], '')
  view.button('夹入书签').onClick()
  assert.deepEqual(Object.keys(readBookmark()).sort(), ['href', 'savedAt', 'slug', 'title'])
  assert.equal(view.button('已夹书签')['aria-pressed'], true)
  view.button('已夹书签').onClick()
  assert.equal(readBookmark(), null)
  window.scrollY = 580
  window.dispatchEvent(new Event('scroll'))
  view.button('夹入书签').onClick()
  const mark = readBookmark()
  assert.equal(mark.headingId, '开篇-2')
  assert.equal(mark.headingText, '开篇')
  assert.equal(mark.href, sample.href + '#' + encodeURIComponent('开篇-2'))
  assert.equal(view.find((n) => n.props['aria-current'] === 'location').href, '#' + mark.headingId)
})

test('静态与在线阅读都用同一书签文案、用途提示与按下状态，并能取消', (t) => {
  setup(t)
  for (const online of [false, true]) {
    const article = online ? { slug: sample.slug, title: sample.title } : sample
    const view = mount(() => Contents({ article, online, items: [] }))
    const add = view.button('夹入书签')
    assert.equal(add.title, '记住当前阅读章节，下次可在首页和银杏手账一键续读')
    assert.equal(add['aria-pressed'], false)
    add.onClick()
    const cancel = view.button('已夹书签')
    assert.equal(cancel.title, '已记住当前阅读进度，点击可取消书签')
    assert.equal(cancel['aria-pressed'], true)
    cancel.onClick()
    assert.equal(readBookmark(), null)
    assert.equal(view.button('夹入书签')['aria-pressed'], false)
  }
})

test('在线中文 slug 和小节可恢复，章节移除后回到文首，无目录仍能夹书签', (t) => {
  setup(t)
  const article = { slug: '部署笔记', title: '小服务器' }
  const items = [{ id: '准备', text: '准备' }]
  const scrolled = []
  window.scrollY = 180
  document.getElementById = () => ({
    matches: () => true,
    getBoundingClientRect: () => ({ top: 120 }),
    scrollIntoView: () => scrolled.push('准备'),
  })
  const read = () => mount(() => Contents({ article, items, online: true }))
  read().button('夹入书签').onClick()
  const mark = readBookmark()
  assert.equal(
    mark.href,
    '/blog/read/?slug=' + encodeURIComponent(article.slug) + '#' + encodeURIComponent('准备'),
  )
  location.hash = new URL(mark.href, 'https://example.test').hash
  assert.equal(read().button('已夹书签')['aria-pressed'], true)
  document.getElementById = () => null
  window.scrollTo = (x, y) => scrolled.push([x, y])
  const empty = []
  const view = mount(() => Contents({ article, items: empty, online: true }))
  assert.equal(
    view.find((node) => node.type === 'details'),
    undefined,
  )
  assert.ok(view.button('已夹书签'))
  assert.deepEqual(scrolled, ['准备', [0, 0]])
})

test('在线阅读器不向书签、标题或指标传递草稿', async (t) => {
  setup(t)
  const paths = []
  mockGlobals(t, {
    fetch: async (path) => {
      paths.push(path)
      return Response.json({ slug: sample.slug, status: 'draft', title: '测试草稿' })
    },
  })
  const view = mount(() => OnlineReader({ posts: [] }))
  await view.flush()
  await view.flush()
  assert.deepEqual(paths, ['/api/posts/rust-2c4g'])
  assert.equal(document.title, undefined)
  assert.doesNotMatch(text(view.draw()), /测试草稿/)
  assert.equal(
    view.find((n) => n.type === Contents),
    undefined,
  )
})

test('本机存储受限时同页仍可临时保存和移除，不复活旧书签', (t) => {
  const data = setup(t)
  data.set(key, JSON.stringify(sample))
  const deny = () => {
    throw new Error('浏览器限制')
  }
  localStorage.setItem = localStorage.removeItem = deny
  const calls = []
  const stop = watchBookmark((mark) => calls.push(mark?.title ?? null))
  assert.equal(saveBookmark({ ...sample, title: '临时' }), false)
  assert.equal(readBookmark().title, '临时')
  assert.equal(removeBookmark(), false)
  assert.equal(readBookmark(), null)
  stop()
  assert.deepEqual(calls, [sample.title, '临时', null])
  localStorage.removeItem = (k) => data.delete(k)
  removeBookmark()
  localStorage.getItem = deny
  assert.equal(readBookmark(), null)
})
