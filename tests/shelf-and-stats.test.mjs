import test from 'node:test'
import assert from 'node:assert/strict'
import { filterPosts } from '../src/lib/articles.ts'
import { filterUrl, readFilters, tagCounts, toggleTag, tagCapacity } from '../src/lib/blogFilters.ts'
import { defaultColumn, themes, volumes } from '../src/lib/columns.ts'
import { chartPoints, comparison, volume } from '../src/components/studio/visitChart.ts'
import { moveColumn } from '../src/components/studio/columnOrder.ts'
import { mockGlobals, mount, text, walk } from './helpers/components.mjs'
import { unmount } from './helpers/draft-hooks.mjs'

const { default: Visits, Trend, Overview } = await import('../src/components/studio/Visits.tsx')
const { default: TagPicker } = await import('../src/components/blog/TagPicker.tsx')
const { default: Bookshelf } = await import('../src/components/blog/Bookshelf.tsx')
const { ColumnCover } = await import('../src/components/blog/ColumnCover.tsx')

test('E2 · 比较零基数、环比、极小变动和图床字节单位均有明确定义', () => {
  assert.equal(comparison(0, 0), '持平')
  assert.equal(comparison(1, 0), '新增')
  assert.equal(comparison(1, 3), '↓ 66.7%')
  assert.equal(comparison(10001, 10000), '↑ <0.1%')
  assert.deepEqual([0, 1536, 2 ** 21, 2 ** 30].map(volume), ['0 B', '1.5 KB', '2.0 MB', '1.0 GB'])
})

const daily = Array.from({ length: 30 }, (_, i) => ({
  day: '2026-11-' + String(i + 1).padStart(2, '0'),
  views: i,
}))
test('E2 · 面积曲线不越界，30 天节点和峰值能用键盘读取，零访问月份也有基线', () => {
  const chart = chartPoints(daily, 330)
  assert.equal(chart.peakIndex, 29)
  assert.equal(chart.peak, 29)
  assert.equal(chart.points[29].label, '2026-11-30 周一 · 29 次访问')
  assert.equal(chart.line.match(/C/g).length, 29)
  assert.ok(chart.points.every(({ x, y }) => x >= 18 && x <= 312 && y >= 27 && y <= 171))
  assert.ok(
    chartPoints(
      daily.map((p) => ({ ...p, views: 0 })),
      250,
    ).points.every((p) => p.y === 171),
  )
  const view = mount(() => Trend({ data: { daily: daily.slice(-7), daily_30: daily } }))
  const nodes = () => walk(view.draw()).filter((n) => n.props.className === 'chart-point')
  assert.equal(nodes().length, 7)
  view.button('近 30 天').onClick()
  assert.equal(nodes().length, 30)
  nodes()[29].props.onFocus()
  assert.match(text(view.draw()), /2026-11-30 周一 · 29 次访问/)
  nodes()[0].props.onPointerEnter()
  assert.match(text(view.draw()), /2026-11-30 周一 · 29 次访问/)
  nodes()[0].props.onPointerMove({ movementX: 1 })
  assert.match(text(view.draw()), /2026-11-01 周日 · 0 次访问/)
  nodes()[0].props.onKeyDown({ key: 'Escape' })
  assert.equal(
    view.find((n) => n.props.className === 'chart-guide'),
    undefined,
  )
})

test('E2 · 4 张 KPI 用相同快照计算，空资产比例不会出现 NaN', () => {
  const overview = {
    total_notes: 4,
    today_views: 1,
    yesterday_views: 2,
    week_views: 18,
    prev_week_views: 16,
    published_posts: 0,
    private_posts: 0,
    draft_posts: 0,
    total_likes: 1,
    total_comments: 9,
    total_guestbook: 8,
    media_bytes: 2048,
    media_count: 1,
  }
  const cards = Overview({ data: { overview, total_views: 86 } })
  assert.deepEqual(
    cards.props.children.map((n) => n.props.value),
    [86, 18, 0, 1],
  )
  assert.ok(
    walk(cards)
      .filter((n) => n.type === 'i')
      .every((n) => n.props.style.width === 0),
  )
  assert.match(text(cards), /2\.0 KB/)
})

test('E2 · 隐藏时停表，返回立即刷新，手动暂停后不因可见性重复请求，卸载后清理', async (t) => {
  let n = 0
  const timers = new Map()
  const document = Object.assign(new EventTarget(), { hidden: false })
  mockGlobals(t, {
    document,
    window: {
      setInterval(fn, ms) {
        timers.set(ms, fn)
        return ms
      },
    },
    clearInterval: (id) => timers.delete(id),
    fetch: async () => {
      n++
      return Response.json({})
    },
  })
  t.after(unmount)
  const show = (value) => {
    document.hidden = !value
    document.dispatchEvent(new Event('visibilitychange'))
  }
  const view = mount(() => Visits({ active: true, token: 'local' }))
  await view.flush()
  assert.equal(n, 1)
  timers.get(15000)()
  await view.flush()
  assert.equal(n, 2)
  show(false)
  assert.equal(timers.size, 0)
  show(true)
  await view.flush()
  assert.equal(n, 3)
  view.button('自动刷新').onClick()
  await view.flush()
  assert.equal(timers.size, 0)
  show(false)
  show(true)
  assert.equal(n, 3)
  view.button('刷新').onClick()
  await view.flush()
  assert.equal(n, 4)
  view.button('自动刷新').onClick()
  await view.flush()
  assert.equal(n, 5)
  unmount()
  show(true)
  assert.equal(timers.size, 0)
  assert.equal(n, 5)
})

const posts = [
  {
    category: '系统',
    columns: ['系统', '随记', '系统'],
    title: '新稿',
    date: '2026-02-01',
    tags: ['Java', 'Java', 'Axum'],
  },
  { category: '随记', title: 'Kumo', date: '2026-01-01', updated: '2026-03-01', tags: ['Java', 'C++'] },
  { category: '游戏', title: '旧稿', date: '2026-01-01', tags: ['C++', 'Godot'] },
]
test('E3 · 每篇只计一次，先频次再字典序，交集与专栏、关键词叠加，组外已选标签置顶且可清除', () => {
  assert.deepEqual(
    tagCounts(posts, []).map(({ tag, count }) => [tag, count]),
    [
      ['C++', 2],
      ['Java', 2],
      ['Axum', 1],
      ['Godot', 1],
    ],
  )
  const both = toggleTag(toggleTag([], 'Java'), 'Axum')
  assert.deepEqual(filterPosts(posts, '随记', both, '新稿'), [posts[0]])
  assert.deepEqual(filterPosts(posts, '游戏', both, ''), [])
  assert.deepEqual(toggleTag(both, 'Java'), ['Axum'])
  const scoped = filterPosts(posts, '系统', [], '')
  assert.deepEqual(tagCounts(scoped, ['Godot']), [
    { tag: 'Godot', count: 0 },
    { tag: 'Axum', count: 1 },
    { tag: 'Java', count: 1 },
  ])
})

test('E3 · 两种 URL、中文、C++、逗号、百分号和反斜线可逆，保留其他参数与锚点', () => {
  const href = 'https://local.invalid/blog/?keep=1&tag=Java#tail'
  assert.deepEqual(readFilters('?tag=Java'), { category: '', tags: ['Java'] })
  assert.deepEqual(readFilters('?tags=Java%2CAxum,Java'), { category: '', tags: ['Java', 'Axum'] })
  const tags = ['C++', '算法,图论', 'a\\b', '100%', 'C#']
  const url = filterUrl(href, '专栏', tags)
  assert.equal(url.hash, '#tail')
  assert.equal(url.searchParams.get('keep'), '1')
  assert.deepEqual(readFilters(url.search), { category: '专栏', tags })
  assert.equal(filterUrl(href, '', ['Java', 'Axum']).search, '?keep=1&tags=Java,Axum')
  assert.equal(filterUrl(url.href, '', []).search, '?keep=1')
})

test('E3 · 单行最多八个热门标签，窄屏为更多按钮留宽，选中项不会被截去', () => {
  assert.equal(tagCapacity(920, Array(8).fill(70), 100, 35, 0), 8)
  assert.equal(tagCapacity(320, Array(8).fill(78), 110, 32, 0), 2)
  assert.equal(tagCapacity(320, Array(8).fill(78), 110, 32, 6), 6)
  assert.equal(tagCapacity(320, [74, 74, 74], 106, 3, 0), 3)
})

test('E3 · 更多标签弹层内搜索与连续选择不收起，Esc 或外部点击收起并清空搜索', (t) => {
  const document = new EventTarget()
  mockGlobals(t, { document })
  t.after(unmount)
  const counts = Array.from({ length: 32 }, (_, i) => ({ tag: 'tag' + i, count: 32 - i }))
  const picked = []
  const picker = mount(() => TagPicker({ counts, selected: [], toggle: (tag) => picked.push(tag) }))
  const trigger = () => picker.find((n) => n.props['aria-controls'] === 'article-tags')
  assert.equal(trigger()['aria-expanded'], false)
  trigger().onClick()
  picker.find((n) => n.type === 'input').onChange({ target: { value: 'TAG2' } })
  for (const i of [21, 22]) picker.find((n) => n.props.title === 'tag' + i).onClick()
  assert.deepEqual(picked, ['tag21', 'tag22'])
  assert.equal(trigger()['aria-expanded'], true)
  document.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape' }))
  assert.equal(trigger()['aria-expanded'], false)
  trigger().onClick()
  assert.equal(picker.find((n) => n.type === 'input').value, '')
  document.dispatchEvent(new Event('pointerdown'))
  assert.equal(trigger()['aria-expanded'], false)
})

test('E4 · 静态和在线专栏归并去重，置顶和手动排序优先，预备专栏仅在管理模式列出', () => {
  const saved = ['筹备中', '游戏', '系统'].map((name, i) => ({
    ...defaultColumn(name),
    order: i,
    pinned: name === '系统',
  }))
  const list = volumes(posts, saved)
  assert.deepEqual(
    list.map((p) => [p.name, p.count]),
    [
      ['系统', 1],
      ['游戏', 1],
      ['随记', 2],
    ],
  )
  assert.equal(list[2].latest, '2026-03-01')
  assert.equal(list[2].headline, 'Kumo')
  assert.equal(volumes(posts, saved, true).length, 4)
  assert.equal(Object.keys(themes).length, 5)
  assert.equal(defaultColumn('算法').theme, defaultColumn('算法').theme)
})

test('E4 · 管理端的草稿和私密稿仅计入内部篇数，不改变书架顺序、更新时间或公开导语', () => {
  const books = volumes(
    [
      { category: '开发', date: '2026-01-01', title: '公开手记', status: 'published' },
      { category: '开发', date: '2026-04-05', title: '私密手记', status: 'private' },
      { category: '开发', date: '2026-06-09', title: '草稿', status: 'draft' },
      { category: '算法', date: '2026-02-02', title: '题解一' },
      { category: '算法', date: '2026-02-03', title: '题解二' },
    ],
    [],
    true,
  )
  assert.deepEqual(
    books.map((b) => [b.name, b.count, b.published]),
    [
      ['算法', 2, 2],
      ['开发', 3, 1],
    ],
  )
  assert.equal(books[1].headline, '公开手记')
  assert.equal(books[1].latest, '2026-01-01')
})

test('E4 · 排序只提交允许公开的配置字段，不改变输入，不跨置顶分组', () => {
  const ranked = volumes(posts)
  const moved = moveColumn([], ranked, 0, 1)
  assert.deepEqual(
    moved.map((e) => e.name),
    [ranked[1].name, ranked[0].name],
  )
  assert.deepEqual(Object.keys(moved[0]).sort(), ['cover', 'name', 'order', 'pinned', 'summary', 'theme'])
  assert.deepEqual(
    volumes(posts, moved).map((b) => b.name),
    [ranked[1].name, ranked[0].name, ranked[2].name],
  )
  ranked[0].pinned = true
  assert.deepEqual(moveColumn([], ranked, 1, -1), [])
})

test('E4 · 12 张书封可展开和收起，自定义图加载失败回退本地矢量封面', () => {
  const books = volumes(Array.from({ length: 12 }, (_, i) => ({ category: '测试' + i })))
  const shelf = mount(() => Bookshelf({ books, category: '', select: () => {} }))
  assert.equal(shelf.find((n) => n.props.id === 'shelf-rest')['data-expanded'], false)
  const button = () => shelf.find((n) => n.props['aria-controls'] === 'shelf-rest')
  assert.equal(text(button().children).trim(), '全部专栏 (12)')
  button().onClick()
  assert.equal(shelf.find((n) => n.props.id === 'shelf-rest')['data-expanded'], true)
  assert.equal(text(button().children).trim(), '收起专栏')
  button().onClick()
  assert.equal(shelf.find((n) => n.props.id === 'shelf-rest')['data-expanded'], false)
  const book = { ...books[0], cover: '/images/test.webp' }
  const art = mount(() => ColumnCover({ book }))
  art.find((n) => n.type === 'img').onError()
  assert.ok(art.find((n) => n.type === 'svg'))
  book.cover = '/images/replaced.webp'
  assert.equal(art.find((n) => n.type === 'img').src, book.cover)
})
