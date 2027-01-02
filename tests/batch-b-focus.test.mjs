import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'
import { mockGlobals, mount, text, walk } from './helpers/components.mjs'
import { unmount } from './helpers/draft-hooks.mjs'
import { defaultColumn, volumes } from '../src/lib/columns.ts'

const router = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'astro:transitions/client')
      return { shortCircuit: true, url: 'data:text/javascript,export async function navigate(){}' }
    return next(specifier, context)
  },
})
const { default: BlogFilter } = await import('../src/components/blog/BlogFilter.tsx')
const { default: Bookshelf } = await import('../src/components/blog/Bookshelf.tsx')
const { ColumnCover } = await import('../src/components/blog/ColumnCover.tsx')
const { default: TagPicker } = await import('../src/components/blog/TagPicker.tsx')
const { default: PostList } = await import('../src/components/blog/PostList.tsx')
router.deregister()

const python = {
  ...defaultColumn('Python'),
  theme: 'sage',
  cover: '/images/columns/kumo/python.webp',
  summary: '从第一个脚本到可部署的应用。\n每次迭代都记下一个实用细节。',
}

test('F04 · 选中一册后仅保留完整封面横幅，切换可展开所有专栏并自动再次聚焦', (t) => {
  t.after(unmount)
  mockGlobals(t, { window: new EventTarget(), document: new EventTarget() })
  const names = ['Python', ...Array.from({ length: 19 }, (_, i) => '专题' + i)]
  const books = volumes(names.map((category) => ({ category, date: '2026-10-02' })), [python])
  const props = { books, category: '', select: (name) => { props.category = name } }
  const view = mount(() => Bookshelf(props))
  const cards = () => walk(view.draw()).filter((n) => n.props.className === 'volume')
  const toggle = () => view.button('切换专栏')
  assert.equal(view.find((n) => n.props.id === 'shelf-rest')['data-expanded'], false)
  view.find((n) => n.props['aria-label'] === 'Python · 1 篇').onClick()
  assert.equal(cards().length, 0)
  assert.equal(view.find((n) => n.type === ColumnCover).book.cover, python.cover)
  assert.equal(view.find((n) => n.props.className === 'shelf-banner')['data-ink'], python.theme)
  assert.equal(view.find((n) => n.type === 'h2').children, 'Python')
  assert.equal(view.find((n) => n.type === 'p').children, python.summary)
  assert.equal(view.find((n) => n.type === 'time').dateTime, '2026-10-02')
  toggle().onClick()
  assert.equal(cards().length, 20)
  assert.equal(view.find((n) => n.props.id === 'shelf-rest')['data-expanded'], true)
  toggle().onClick()
  assert.equal(cards().length, 0)
  toggle().onClick()
  cards().at(-1).props.onClick()
  assert.equal(view.find((n) => n.type === 'h2').children, books.at(-1).name)
  assert.equal(toggle()['aria-expanded'], false)
  toggle().onClick()
  document.dispatchEvent(new Event('kumoma:before-traverse', { cancelable: true }))
  assert.equal(cards().length, 0)
  toggle().onClick()
  window.dispatchEvent(new Event('popstate'))
  assert.equal(cards().length, 0)
  view.button('返回全部文章').onClick()
  assert.equal(cards().length, 20)
  assert.equal(view.find((n) => n.props.id === 'shelf-rest')['data-expanded'], false)
})

test('F04 · URL 直达、切换与历史恢复按专栏聚合多归属文章及标签，返回全部时退出筛选', async (t) => {
  const location = new URL('http://localhost/blog/?category=Python&keep=1#list')
  const rows = [
    { slug: 'py', columns: ['Python'], tags: ['异步'] },
    { slug: 'shared', columns: ['C++', 'Python'], tags: ['跨语言'], updated_at: '2026-12-11T18:03:01Z' },
    { slug: 'cpp', columns: ['C++'], tags: ['指针'] },
  ].map((row) => ({ ...row, category: row.columns[0], title: row.slug, created_at: '2026-12-01', word_count: 35 }))
  const history = {
    replaceState(state) { this.state = state },
    pushState(_, __, url) { location.href = url },
  }
  t.after(unmount)
  mockGlobals(t, {
    location, history, window: new EventTarget(),
    fetch: async (path) => Response.json(path === '/api/posts' ? rows : { items: [python] }),
  })
  const view = mount(() => BlogFilter({ posts: [] }))
  const shelf = () => view.find((n) => n.type === Bookshelf)
  const tags = () => view.find((n) => n.type === TagPicker)
  const slugs = () => view.find((n) => n.type === PostList).posts.map(({ slug }) => slug)
  assert.equal(shelf().category, 'Python')
  await view.flush()
  assert.deepEqual(slugs(), ['py', 'shared'])
  const book = shelf().books.find(({ name }) => name === 'Python')
  assert.equal(book.latest, '2026-12-12')
  assert.equal(book.count, 2)
  assert.equal(book.cover, python.cover)
  assert.ok(tags().counts.every(({ tag }) => tag !== '指针'))
  tags().toggle('异步')
  const back = location.href
  view.find((n) => n.type === 'input').onChange({ target: { value: 'py' } })
  shelf().select('C++')
  const forward = location.href
  assert.deepEqual(Object.fromEntries(location.searchParams), { category: 'C++', keep: '1' })
  assert.equal(location.hash, '#list')
  assert.deepEqual(slugs(), ['shared', 'cpp'])
  assert.ok(tags().counts.every(({ tag }) => tag !== '异步'))
  for (const [url, expected] of [[back, ['py']], [forward, ['shared', 'cpp']]]) {
    location.href = url
    window.dispatchEvent(new Event('popstate'))
    assert.deepEqual(slugs(), expected)
    assert.equal(shelf().category, location.searchParams.get('category'))
  }
  tags().toggle('指针')
  shelf().select('')
  assert.equal(location.search, '?keep=1')
  assert.deepEqual(slugs(), ['py', 'shared', 'cpp'])
})

test('同一博客页内的专栏和标签可逐项后退前进，不交给 Astro 换页，离开和重进仍可遍历', async (t) => {
  t.after(unmount)
  const location = new URL('https://trial.test/blog/?keep=X%20Y#list')
  const document = new EventTarget()
  const scrolls = []
  const window = Object.assign(new EventTarget(), {
    scrollX: 0, scrollY: 40, scrollTo: (options) => scrolls.push(options.top),
  })
  const entries = [{ href: location.href, state: { index: 7, scrollX: 0, scrollY: 40, other: '保留' } }]
  let pos = 0
  const history = {
    get state() { return entries[pos].state },
    replaceState(state) { entries[pos].state = structuredClone(state) },
    pushState(state, _, url) {
      entries.splice(++pos, Infinity, { state: structuredClone(state), href: String(url) })
      location.href = String(url)
    },
  }
  const calls = []
  mockGlobals(t, {
    location, document, window, history,
    fetch: async (url) => { calls.push(url); return Response.json(url === '/api/posts' ? [] : { items: [] }) },
  })
  const restore = (index) => {
    pos = index
    location.href = entries[index].href
    return document.dispatchEvent(new Event('kumoma:before-traverse', { cancelable: true }))
  }
  let view = mount(() => BlogFilter({ posts: [] }))
  await view.flush()
  const shelf = () => view.find((n) => n.type === Bookshelf)
  const tags = () => view.find((n) => n.type === TagPicker)
  shelf().select('C++')
  shelf().select('C++')
  tags().toggle('库,表')
  assert.equal(entries.length, 3)
  for (const { href, state } of entries) {
    assert.equal(state.index, 7)
    assert.equal(state.other, '保留')
    assert.equal(new URL(href).hash, '#list')
    assert.equal(new URL(href).searchParams.get('keep'), 'X Y')
  }
  for (const target of [1, 0, 1, 2]) {
    assert.equal(restore(target), false)
    assert.equal(shelf().category, target ? 'C++' : '')
    assert.deepEqual(tags().selected, target === 2 ? ['库,表'] : [])
  }
  assert.deepEqual(scrolls, [40, 40, 40, 40])
  assert.deepEqual(calls, ['/api/posts', '/api/columns'])
  assert.equal(entries.length, 3)
  // 慢速文章导航未完成时，必须让 Astro 处理后退并取消上一个请求。
  const pending = new AbortController()
  document.dispatchEvent(Object.assign(new Event('astro:before-preparation'), { signal: pending.signal }))
  assert.equal(restore(1), true)
  pending.abort()
  assert.equal(restore(2), false)
  unmount()
  assert.equal(restore(2), true)
  view = mount(() => BlogFilter({ posts: [] }))
  await view.flush()
  assert.equal(restore(1), false)
  assert.deepEqual(tags().selected, [])
  assert.equal(shelf().category, 'C++')
  // 前后两次从不同入口进博客，以及其它地址、非筛选参数和锚点变化，都归路由器处理。
  const marked = history.state
  for (const [href, state] of [
    ['/blog/?keep=X+Y#list', { index: 7 }],
    ['/blog/?keep=X+Y#list', null],
    ['/blog/read/?slug=xx', marked],
    ['/studio/', marked],
    ['/blog/?keep=other#list', marked],
    ['/blog/?keep=X+Y#other', marked],
  ]) {
    entries.push({ href: new URL(href, location).href, state })
    assert.equal(restore(entries.length - 1), true)
  }
})

test('F04 · 聚焦直达等待在线书架，空封面和失效图片均回退为同色和纸插画', () => {
  const props = { books: [], category: 'Python', loading: true }
  const view = mount(() => Bookshelf(props))
  assert.match(text(view.draw()), /正在翻开专栏/)
  props.loading = false
  props.books = volumes([{ category: 'Python' }], [python])
  const book = view.find((n) => n.type === ColumnCover).book
  unmount()
  const cover = mount(() => ColumnCover({ book }))
  assert.equal(cover.find((n) => n.type === 'img').src, python.cover)
  cover.find((n) => n.type === 'img').onError()
  assert.ok(cover.find((n) => n.type === 'svg'))
  book.cover = ''
  assert.ok(cover.find((n) => n.type === 'svg'))
  assert.equal(cover.find((n) => n.props.className === 'column-cover')['data-ink'], python.theme)
  unmount()
})
