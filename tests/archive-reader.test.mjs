import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { marked } from 'marked'
import { mathLexer } from '../src/lib/mathTokens.ts'
import { imageAlignment, imageReferrerPolicy } from '../src/lib/mediaPolicy.ts'
import { mergePosts, filterPosts, categoryUrl } from '../src/lib/articles.ts'
import { mockGlobals, mount, text, walk } from './helpers/components.mjs'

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
const { default: OnlineReader } = await import('../src/components/blog/OnlineReader.tsx')
const { default: Conversation } = await import('../src/components/blog/Conversation.tsx')
router.deregister()

function parse(body) {
  const parser = mathLexer('testmark-')
  const html = marked.parser(parser.lex(body))
  return { html, formulas: parser.formulas.map((f) => f.tex.trim()) }
}

test('仅正文中的行内及多行块公式创建占位，原 LaTeX 不拼入 DOM', () => {
  const result = parse('欧拉 $a_i + b$ 和 $x^2$\n\n$$\n\\frac{1}{2}\n$$\n\n$<script>bad</script>$')
  assert.deepEqual(result.formulas, ['a_i + b', 'x^2', '\\frac{1}{2}', '<script>bad</script>'])
  assert.doesNotMatch(result.html, /<script>|frac/)
  assert.equal(result.html.match(/testmark-/g).length, 4)
})

test('围栏、缩进代码、行内代码、转义、价格与未配对金额不触发公式加载', () => {
  const tick = String.fromCharCode(96)
  for (const example of [
    tick + '$x$' + tick,
    '~~~js\n$x$\n~~~',
    '    $$x$$',
    '\\$x\\$',
    '$100',
    '$100.50 或 $90',
    '价格 $100 和 $200，税后 $250',
    '$100$',
    '$bad\n\ntext$',
    '$$abc\n\nxyz$$',
    '$unclosed',
    '<code>$x$</code>',
  ])
    assert.deepEqual(parse(example).formulas, [], example)
  assert.deepEqual(parse('花 $100 后 $x+1$').formulas, ['x+1'])
})

test('图链策略按精确 origin 匹配，同源和媒体域名可发送来源，第三方无来源', () => {
  const policy = (src) => imageReferrerPolicy(src, 'https://media.example/hero/', 'https://example.org')
  for (const src of ['/uploads/x', '/images/x', 'https://media.example/blog/x', 'https://example.org/i'])
    assert.equal(policy(src), 'strict-origin-when-cross-origin')
  for (const src of [
    'https://media.example.evil.test/x',
    'https://media.example@evil.test/x',
    '//other.test',
    'data:,x',
  ])
    assert.equal(policy(src), 'no-referrer')
  for (const pos of ['center', 'left', 'right'])
    assert.equal(imageAlignment('/x#pic_' + pos), 'md-img-' + pos)
  assert.equal(imageAlignment('/x#pic_center extra'), '')
})

const online = (i) => ({
  title: '文章' + i,
  slug: 'test-' + i,
  summary: '',
  word_count: 100,
  status: 'published',
  columns: ['主题' + (i % 19), '专题 C++'],
  category: '主题' + (i % 19),
  tags: ['标签'],
  style_preset: 'paper',
  created_at: new Date(Date.UTC(2025, 0, i + 1)).toISOString(),
})
test('多专栏可检索与组合筛选，同一在线稿只出现一次且隐藏非公开状态', () => {
  const rows = mergePosts(
    [],
    [online(0), { ...online(1), status: 'private' }, { ...online(2), status: 'draft' }],
  )
  assert.equal(rows.length, 1)
  assert.equal(filterPosts(rows, '专题 C++', '标签', '专题 c++').length, 1)
  assert.equal(categoryUrl('专题 C++'), '/blog/?category=%E4%B8%93%E9%A2%98%20C%2B%2B')
})
test('163 篇文章按 30 条增量展示，URL 筛选、清空和全文列表搜索仍覆盖尾页', async (t) => {
  const calls = []
  mockGlobals(t, {
    location: { search: '?category=专题%20C%2B%2B&tag=标签' },
    fetch: async (p) => {
      calls.push(p)
      return Response.json(Array.from({ length: 163 }, (_, i) => online(i)))
    },
  })
  const view = mount(() => BlogFilter({ posts: [] }))
  await view.flush()
  const count = () => view.find((n) => n.type === PostList).posts.length
  assert.equal(count(), 30)
  const shelf = () => view.find((n) => n.type === Bookshelf)
  assert.equal(shelf().category, '专题 C++')
  assert.equal(shelf().books.length, 20)
  assert.deepEqual(view.find((n) => n.type === TagPicker).selected, ['标签'])
  view.button('加载更多（剩余 133 篇）').onClick()
  assert.equal(count(), 60)
  view.button('展开全部').onClick()
  assert.equal(count(), 163)
  view.find((n) => n.type === 'input').onChange({ target: { value: '文章0' } })
  assert.equal(count(), 1)
  assert.deepEqual(calls, ['/api/posts', '/api/columns'])
})
test('P2 公开筛选保留原参数、锚点和路由状态，后退恢复，私密分类与标签不进入网址', async (t) => {
  const location = new URL('http://localhost/blog/?keep=1#list')
  const window = new EventTarget()
  const writes = []
  const history = {
    state: { index: 7 },
    replaceState(state) { this.state = state },
    pushState(state, _, url) {
      assert.equal(state, history.state)
      location.href = String(url)
      writes.push(location.href)
    },
  }
  const own = { ...online(1), status: 'private', columns: ['内部专栏'], tags: ['不公开'], updated_at: online(1).created_at }
  mockGlobals(t, {
    location, window, history,
    sessionStorage: { getItem: () => 'test' },
    fetch: async (path) => Response.json(path.includes('/studio/') ? [own] : [online(0), online(1)]),
  })
  const view = mount(() => BlogFilter({ posts: [] }))
  await view.flush()
  await view.flush()
  const shelf = () => view.find((n) => n.type === Bookshelf)
  const tags = () => view.find((n) => n.type === TagPicker)
  shelf().select('专题 C++')
  tags().toggle('标签')
  assert.equal(location.hash, '#list')
  assert.deepEqual(Object.fromEntries(location.searchParams), { keep: '1', category: '专题 C++', tags: '标签' })
  location.search = '?category=主题0'
  window.dispatchEvent(new Event('popstate'))
  assert.equal(shelf().category, '主题0')
  assert.deepEqual(tags().selected, [])
  assert.equal(view.find((n) => n.type === PostList).posts.length, 1)
  view.button('🔒 仅自己可见（1）').onClick()
  const n = writes.length
  shelf().select('内部专栏')
  tags().toggle('不公开')
  assert.equal(shelf().category, '内部专栏')
  assert.deepEqual(tags().selected, ['不公开'])
  assert.equal(writes.length, n)
  assert.doesNotMatch(decodeURIComponent(writes.join(' ')), /内部专栏|不公开/)
})

for (const status of ['private', 'draft']) {
  test('仅有会话时静默预览 ' + status + '，无统计、公开评论和书签', async (t) => {
    const calls = []
    mockGlobals(t, {
      location: { search: '?slug=test-0&preview=studio' },
      sessionStorage: { getItem: () => 'fixture' },
      fetch: async (p) => {
        calls.push(p)
        return p.includes('/studio/')
          ? Response.json({ ...online(0), content_md: '预览', related_projects: [], status })
          : Response.json({ detail: '未找到文章' }, { status: 404 })
      },
    })
    const view = mount(() => OnlineReader({ posts: [] }))
    await view.flush()
    await view.flush()
    assert.match(text(view.draw()), /仅管理员可见/)
    assert.ok(!walk(view.draw()).some((n) => n.type === Conversation || n.props.article || n.type?.name === 'ArticleLicense'))
    assert.deepEqual(calls.sort(), ['/api/posts/test-0', '/api/studio/posts/test-0'])
  })
}
test('匿名和会话失效时均不显示私密入口，也不发登录事件', async (t) => {
  for (const token of ['', 'expired']) {
    const events = [],
      paths = []
    mockGlobals(t, {
      sessionStorage: { getItem: () => token },
      document: { dispatchEvent: (e) => events.push(e.type) },
      fetch: async (p) => {
        paths.push(p)
        return p.includes('/studio/') ? Response.json({}, { status: 401 }) : Response.json([])
      },
    })
    const view = mount(() => BlogFilter({ posts: [] }))
    await view.flush()
    await view.flush()
    assert.doesNotMatch(text(view.draw()), /仅自己|登录|🔒/)
    assert.deepEqual(paths, ['/api/posts', '/api/columns', ...(token ? ['/api/studio/posts'] : [])])
    assert.deepEqual(events, [])
  }
})
