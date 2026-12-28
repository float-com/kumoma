import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { siteDate, siteDateTime } from '../src/lib/siteDate.ts'
import { mergePosts, words, readUrl, filterPosts, validSlug } from '../src/lib/articles.ts'
import { plain, presets, api, ApiError, errorText } from '../src/lib/api.ts'

const local = [
  {
    slug: 'archived',
    title: '早期笔记',
    category: '随笔',
    tags: [],
    timestamp: Date.parse('2026-01-20'),
    href: '/blog/archived/',
  },
  { slug: 'shared', title: '静态版本', timestamp: Date.parse('2026-01-10'), href: '/blog/shared/' },
]
const online = [
  {
    slug: 'shared',
    title: '在线版本',
    category: '架构',
    tags: ['WAL'],
    summary: '一个小站',
    created_at: '2026-01-15T10:20:00Z',
    word_count: 729,
    related_projects: ['rust-node'],
    style_preset: 'hud',
  },
  {
    slug: '开发手记-01',
    title: '季节与画面',
    category: '游戏',
    tags: ['Canvas', '美术'],
    series: '秋日拾果',
    series_order: 1,
    summary: '调色时的发现',
    created_at: '2026-01-21T00:00:00+08:00',
    word_count: 110,
    style_preset: 'journal',
  },
]
test('阅读器、编辑器、在线列表与后端共用词数样例，链接和代码不能按字符数估算', () => {
  const cases = JSON.parse(readFileSync('backend/tests/reading.json', 'utf8'))
  for (const [source, repeat, expected] of cases) {
    assert.equal(words(source.repeat(repeat)), expected)
    const [post] = mergePosts([], [{ ...online[0], word_count: expected }])
    assert.equal(post.minutes, expected > 350 ? 2 : 1)
  }
})
test('站点展示使用 UTC+8，纯日期原样，列表排序保留原时间点', () => {
  for (const [created_at, day] of [
    ['2026-12-31T16:00:00.000Z', '2027-01-01'],
    ['2026-12-31T15:59:59.999Z', '2026-12-31'],
    ['2026-12-31T09:00:00-07:00', '2027-01-01'],
    ['2026-12-31T23:59:00+10:00', '2026-12-31'],
    ['2026-12-31', '2026-12-31'],
  ]) {
    assert.equal(siteDate(created_at), day)
    const [post] = mergePosts([], [{ ...online[0], created_at }])
    assert.equal(post.date, day)
    assert.equal(post.timestamp, Date.parse(created_at))
  }
  assert.equal(siteDateTime('2026-05-31T16:30:45Z'), '2026-06-01 00:30:45')
  assert.equal(siteDateTime('2026-05-31'), '2026-05-31')
})
test('同 Slug 的在线正文优先，统一按时间排序，离线不丢静态入口', () => {
  const sorted = mergePosts(local, online)
  assert.deepEqual(
    sorted.map((p) => p.title),
    ['季节与画面', '早期笔记', '在线版本'],
  )
  assert.equal(sorted[0].preset, 'journal')
  assert.equal(sorted[2].minutes, 3)
  assert.deepEqual(sorted[2].relatedProjects, ['rust-node'])
  assert.equal(sorted[2].href, '/blog/read/?slug=shared')
  assert.deepEqual(mergePosts(local), local)
  assert.equal(local[1].title, '静态版本')
})
test('中文迁移 Slug 在阅读器地址中无损往返，拒绝路径和查询拼接', () => {
  for (const slug of ['云隙-日记', 'kumo_03', '9', '秋日拾果-02']) {
    assert(validSlug(slug))
    assert.equal(new URL(readUrl(slug), 'https://example.com').searchParams.get('slug'), slug)
  }
  for (const slug of ['', 'A', '--x', '/about', 'abc?x=y', '../', 'a b', 'x'.repeat(97)])
    assert.equal(validSlug(slug), false)
})
test('文章列表的关键词、分类、标签可组合筛选', () => {
  const all = mergePosts(local, online)
  assert.equal(filterPosts(all, '游戏', '美术', ' canvas ')[0].slug, '开发手记-01')
  assert.equal(filterPosts(all, '', '', '秋日拾果').length, 1)
  assert.equal(filterPosts(all, '游戏', 'WAL', '').length, 0)
  assert.equal(filterPosts(all, '', '', '').length, 3)
  const namedAll = { ...all[0], category: '全部' }
  assert.deepEqual(filterPosts([...all, namedAll], '全部', '', ''), [namedAll])
  assert.equal(words('初秋的轻风 FastAPI + SQLite 3'), 8)
  assert.deepEqual(Object.keys(presets), ['paper', 'night', 'hud', 'journal'])
})
test('访客文本只解码一层并保留用户输入的字面实体', () => {
  assert.equal(plain('&lt;b&gt;云 &amp; 雨&lt;/b&gt;'), '<' + 'b>云 & 雨</b>')
  assert.equal(plain('&amp;lt;img&amp;gt;'), '&lt;img&gt;')
  assert.equal(errorText(new ApiError('请稍后再试', 429)), '请稍后再试')
  assert.equal(errorText(new Error('private')), '暂时无法连接云隙后端，请稍后重试。')
})
test('写作台令牌仅允许发送至管理接口', async () => {
  for (const path of ['/api/posts', 'https://example.com/api/studio/posts', '/uploads/file.png']) {
    await assert.rejects(api(path, { token: 'test-only' }), /工坊验证范围无效/)
  }
})

test('代理返回 HTML 或格式错误的 JSON 401 都能派发过期事件，公共请求不会影响登录', async (t) => {
  const doc = Object.getOwnPropertyDescriptor(globalThis, 'document')
  const fetch = globalThis.fetch
  globalThis.document = new EventTarget()
  t.after(() => {
    globalThis.fetch = fetch
    if (doc) Object.defineProperty(globalThis, 'document', doc)
    else delete globalThis.document
  })
  let expired = 0
  document.addEventListener('kumoma:auth-expired', (event) => {
    assert.equal(event.detail.token, 'test')
    expired++
  })
  for (const type of ['text/html', 'application/json']) {
    globalThis.fetch = async () =>
      new Response('<html>expired</html>', { status: 401, headers: { 'Content-Type': type } })
    for (const token of ['test', ''])
      await assert.rejects(api('/api/auth/me', { token }), (e) => e instanceof ApiError && e.status === 401)
  }
  assert.equal(expired, 2)
})
