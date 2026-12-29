import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'
import { mockGlobals, mount, text, walk } from './helpers/components.mjs'

// Astro 的虚拟模块只在打包时存在。分类、标签、输入与清空都调用实际组件的处理器。
const router = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'astro:transitions/client')
      return { shortCircuit: true, url: 'data:text/javascript,export async function navigate(){}' }
    return next(specifier, context)
  },
})
const { default: BlogFilter } = await import('../src/components/blog/BlogFilter.tsx')
const { default: Bookshelf } = await import('../src/components/blog/Bookshelf.tsx')
const { default: TagPicker } = await import('../src/components/blog/TagPicker.tsx')
const { default: PostList } = await import('../src/components/blog/PostList.tsx')
const { default: SeriesLinks } = await import('../src/components/blog/SeriesLinks.tsx')
const { default: Contents } = await import('../src/components/blog/Contents.tsx')
router.deregister()

const posts = [
  { category: '开发', tags: ['Rust', 'Python', 'Linux'] },
  { category: '游戏', tags: ['Godot', 'C++', '脚本'] },
  { category: '全部', tags: ['建站', '设计'] },
].map((p, i) => ({
  ...p,
  slug: 'post-' + i,
  title: '开发日记 ' + i,
  timestamp: 3 - i,
  href: '/blog/post-' + i + '/',
  series: '日记',
  seriesOrder: i + 1,
}))

test('Q01 · 三篇文章组合筛选至空后点击清空恢复全列表，真实分类「全部」仍能单独选中', async (t) => {
  mockGlobals(t, { fetch: async () => Response.json([]) })
  const view = mount(() => BlogFilter({ posts }))
  await view.flush()
  const results = () => view.find((n) => n.type === PostList).posts
  const search = () => view.find((n) => n.type === 'input')
  assert.deepEqual(results(), posts)
  const tags = () => view.find((n) => n.type === TagPicker)
  const shelf = () => view.find((n) => n.type === Bookshelf)
  tags().toggle('Godot')
  shelf().select('开发')
  search().onChange({ target: { value: '日记' } })
  assert.deepEqual(tags().selected, ['Godot'])
  assert.deepEqual(tags().counts[0], { tag: 'Godot', count: 0 })
  assert.deepEqual(results(), [])
  view.button('清空筛选').onClick()
  assert.deepEqual(results(), posts)
  assert.deepEqual(tags().selected, [])
  assert.equal(search().value, '')
  assert.equal(shelf().category, '')
  shelf().select('全部')
  assert.deepEqual(results(), [posts[2]])
  shelf().select('')
  assert.deepEqual(results(), posts)
})

test('博客列表不足八个标签时不折叠，混合纸色保留每行的标签', async (t) => {
  mockGlobals(t, { fetch: async () => Response.json([]) })
  const view = mount(() => BlogFilter({ posts: posts.slice(0, 2) }))
  await view.flush()
  const tagProps = view.find((n) => n.type === TagPicker)
  assert.equal(tagProps.counts.length, 6)
  const picker = mount(() => TagPicker(tagProps))
  assert.equal(
    picker.find((n) => n.props['aria-controls'] === 'article-tags'),
    undefined,
  )
  assert.equal(PostList({ posts }).props['data-all-paper'], true)
  const mixed = PostList({ posts: [posts[0], { ...posts[1], preset: 'hud' }] })
  assert.equal(mixed.props['data-all-paper'], false)
  assert.deepEqual(
    walk(mixed)
      .filter((n) => n.type === 'small')
      .map((n) => n.props['data-style']),
    ['paper', 'hud'],
  )
})

test('连载定位与文末上下篇共用一次在线请求和混合排序', async (t) => {
  const requests = []
  const online = {
    slug: 'live',
    title: '在线补篇',
    series: '日记',
    series_order: 2,
    created_at: '2026-01-01',
  }
  mockGlobals(t, {
    document: { querySelector: () => ({ nodeType: 1 }) },
    fetch: async (path) => {
      requests.push(path)
      return Response.json([online])
    },
  })
  const view = mount(() => SeriesLinks({ series: '日记', slug: 'live', posts: [posts[2], posts[0]] }))
  const nav = await view.flush()
  const jump = nav.props.children[0].children
  assert.equal(text(jump), '连载 2 / 3')
  assert.equal(jump.props.href, '#' + nav.props.id)
  assert.equal(view.find((n) => n.props['aria-current'] === 'page').href, '/blog/read/?slug=live')
  assert.equal(view.find((n) => n.type === 'a' && text(n) === '系列上一篇').href, posts[0].href)
  assert.equal(view.find((n) => n.type === 'a' && text(n) === '系列下一篇').href, posts[2].href)
  assert.deepEqual(requests, ['/api/posts'])
})

test('目录随断点切换展开态，保留旧版在线数字锚点与重名标题高亮', (t) => {
  const media = Object.assign(new EventTarget(), { matches: true })
  const items = ['开篇', '开篇-2'].map((id) => ({ id, text: '开篇' }))
  const scrolled = []
  mockGlobals(t, {
    matchMedia: () => media,
    location: { hash: '#section-2' },
    window: new EventTarget(),
    document: {
      getElementById: (id) =>
        id.startsWith('开篇')
          ? {
              getBoundingClientRect: () => ({ top: 120 }),
              scrollIntoView: () => scrolled.push(id),
            }
          : null,
    },
  })
  const view = mount(() => Contents({ items, online: true }))
  const details = view.find((n) => n.type === 'details').ref
  details.current = { open: false }
  media.matches = false
  media.dispatchEvent(new Event('change'))
  assert.equal(details.current.open, true)
  media.matches = true
  media.dispatchEvent(new Event('change'))
  assert.equal(details.current.open, false)
  assert.equal(view.find((n) => n.props['aria-current'] === 'location').href, '#开篇-2')
  assert.deepEqual(scrolled, ['开篇-2'])
})

test('没有二三级标题时隐藏目录，仍能定位在线正文中的中文一级标题', (t) => {
  const scrolled = []
  mockGlobals(t, {
    location: { hash: '#' + encodeURIComponent('标题') },
    document: { getElementById: (id) => ({ matches: () => true, scrollIntoView: () => scrolled.push(id) }) },
  })
  const items = []
  assert.equal(mount(() => Contents({ items, online: true })).draw(), null)
  assert.deepEqual(scrolled, ['标题'])
})
