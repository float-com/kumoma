import test from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import { mount, mockGlobals, walk, text } from './helpers/components.mjs'
import { blankArticle } from '../src/lib/studioSnapshots.ts'
import { parseMarkdown } from '../src/lib/importMarkdown.ts'

const { default: ArticleLibrary } = await import('../src/components/studio/ArticleLibrary.tsx')
const { default: PublishDialog } = await import('../src/components/studio/PublishDialog.tsx')
const { default: VersionDialog } = await import('../src/components/studio/VersionDialog.tsx')
const { default: Moderation } = await import('../src/components/studio/Moderation.tsx')
const sample = {
  ...blankArticle,
  title: '私密稿',
  slug: 'only-me',
  status: 'private',
  category: '技术',
  columns: ['技术', 'Web API'],
  source_platform: 'csdn',
  source_id: 'test-001',
  content_md: '文稿',
}

test('备份导入保留私密状态、有序专栏与来源键，显式无专栏仍为未分类', () => {
  const parse = (meta) => parseMarkdown('sample.md', '---\n' + meta + '\n---\n正文')
  for (const value of ['[技术, Web API, 技术]', '技术、Web API，技术']) {
    const post = parse('status: private\nsourcePlatform: csdn\nsourceId: test-001\ncategory: 旧\ncolumns: ' + value)
    assert.equal(post.status, 'private')
    assert.equal(post.category, sample.category)
    assert.deepEqual(post.columns, sample.columns)
    assert.equal(post.source_platform, 'csdn')
    assert.equal(post.source_id, 'test-001')
  }
  assert.equal(parse('columns: []').category, '未分类')
  assert.deepEqual(parse('category: 未分类\ncolumns: []').columns, [])
  assert.deepEqual(parse('category: 旧稿\ncolumns: []').columns, ['旧稿'])
  assert.equal(parse('source_id: 123').source_id, '123')
  assert.equal(parse('status: published').status, 'draft')
  const invalid = parse('sourceId: ../id')
  assert.equal(invalid.source_id, null)
  assert.match(invalid.warnings.join(), /来源标识/)
  const many = parse('columns: [a,b,c,d,e,f,g,h,i]')
  assert.deepEqual(many.columns, ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'])
  assert.match(many.warnings.join(), /专栏.*8 项/)
  const long = parse('columns: [' + '题'.repeat(33) + ']')
  assert.equal(long.category, '题'.repeat(32))
  assert.match(long.warnings.join(), /32 字/)
})

test('文章库交叉筛选私密与次专栏，阅读页用同一标签页且不附带令牌', () => {
  const entries = ['private', 'draft', 'published'].map((status, id) => ({
    ...sample,
    status,
    title: status,
    id,
    updated_at: '2026-01-01',
    columns: id ? ['其他'] : sample.columns,
  }))
  const view = mount(() => ArticleLibrary({ model: { entries } }))
  view.find((n) => n.props['aria-label'] === '仅自己可见').onClick()
  assert.equal(walk(view.draw()).filter((n) => n.type === 'li').length, 1)
  const filter = view.find((n) => n.props['aria-label'] === '筛选专栏')
  filter.onChange({ target: { value: '其他' } })
  assert.match(text(view.draw()), /没有匹配的文章/)
  filter.onChange({ target: { value: 'Web API' } })
  const link = view.find((n) => n.type === 'a' && text(n).includes('阅读页打开'))
  assert.equal(link.href, '/blog/read/?slug=only-me&preview=studio')
  assert.equal(link.target, undefined)
  assert.ok(view.button('工作台预览'))
})

test('发布设置提交有序专栏和首分类，拒绝超限，静态归档禁止私密保存', async () => {
  let message = ''
  const writes = []
  const model = {
    draft: sample,
    tags: '',
    setMessage: (value) => { message = value },
    save: async (status, _, { draft }) => { writes.push({ status, draft }) },
  }
  const view = mount(() => PublishDialog({ model, setDialogDirty() {} }))
  const field = view.find((n) => n.props.name === 'columns')
  assert.deepEqual(field.selection.values, ['技术', 'Web API'])
  field.onChange({ values: [], input: 'a,b,c,d,e,f,g,h,i' })
  view.button('设为仅自己可见').onClick()
  assert.match(message, /8 个专栏/)
  assert.equal(writes.length, 0)
  field.onChange({ values: [], input: '算法，数学、算法' })
  view.button('设为仅自己可见').onClick()
  assert.equal(writes[0].status, 'private')
  assert.equal(writes[0].draft.category, '算法')
  assert.deepEqual(writes[0].draft.columns, ['算法', '数学'])
  assert.equal(writes[0].draft.source_id, 'test-001')
  field.onChange({ values: [], input: '' })
  view.button('设为仅自己可见').onClick()
  assert.deepEqual(writes[1].draft.columns, [])
  assert.equal(writes[1].draft.category, '未分类')
  model.published = true
  assert.match(text(view.draw()), /立即从公开列表、搜索与订阅中隐藏/)
  model.archived = true
  assert.ok(view.button('设为仅自己可见').disabled)
  assert.ok(view.button('转为草稿').disabled)
})

test('版本冲突明确列出私密状态、次专栏与来源标识差异，覆盖按钮标明可见范围', () => {
  const server = { ...sample, status: 'draft', columns: ['技术'], source_id: 'old-id' }
  const view = mount(() => VersionDialog({ local: sample, server, intent: 'private' }))
  const rows = walk(view.draw()).filter((n) => n.type === 'tr').slice(1)
  assert.deepEqual(rows.map((n) => n.props.children.map(text)), [
    ['发布状态', '仅自己可见', '草稿'],
    ['专栏', '技术、Web API', '技术'],
    ['来源标识', 'csdn / test-001', 'csdn / old-id'],
  ])
  assert.ok(view.button('确认覆盖为仅自己可见'))
})

const photo = (id) => ({
  id,
  url: '/uploads/' + id + '.png?x=1&y=2',
  filename: 'f' + id + '.png',
  mime_type: 'image/png',
  size_bytes: 1024,
  created_at: '2026-12-01',
})
function gallery(t, handle) {
  mockGlobals(t, {
    document: new EventTarget(),
    confirm: () => true,
    fetch: async (path, opts) => path.startsWith('/api/studio/media')
      ? handle(new URL(path, 'https://test.invalid'), opts)
      : Response.json([]),
  })
  return mount(() => Moderation({ token: 'fixture' }))
}

test('模拟 2100 张图时每次只载入 24 张，连点不重复请求，搜索丢弃过期回包', async (t) => {
  const calls = []
  const pending = Promise.withResolvers()
  const view = gallery(t, (url, { signal }) => {
    const params = url.searchParams
    calls.push({ params, signal })
    assert.equal(params.get('limit'), '24')
    const before = Number(params.get('before_id') || 2101)
    if (before === 2053) return pending.promise
    const rows = params.get('q') ? [photo(2100)] : Array.from({ length: 24 }, (_, i) => photo(before - 1 - i))
    return Response.json(rows, { headers: { 'X-Total-Count': params.get('q') ? '1' : '2100' } })
  })
  const images = () => walk(view.draw()).filter((n) => n.type === 'img')
  await view.flush()
  assert.equal(images().length, 24)
  assert.equal(images()[0].props.referrerPolicy, 'strict-origin-when-cross-origin')
  assert.match(text(view.draw()), /24 \/ 2100/)
  const more = view.button('加载更多')
  more.onClick()
  more.onClick()
  await view.flush()
  assert.equal(images().length, 48)
  assert.deepEqual(calls.map(({ params }) => params.get('before_id')), [null, '2077'])
  assert.equal(calls[1].params.has('offset'), false)
  view.button('加载更多').onClick()
  view.find((n) => n.props['aria-label'] === '搜索图床').onChange({ target: { value: ' /uploads/2100.png ' } })
  view.draw()
  assert.ok(calls.at(-1).signal.aborted)
  await wait(280)
  pending.resolve(Response.json([photo(48)]))
  await view.flush()
  assert.equal(calls.at(-1).params.get('q'), '/uploads/2100.png')
  assert.equal(calls.at(-1).params.get('offset'), '0')
  assert.equal(images().length, 1)
  assert.equal(images()[0].props.alt, 'f2100.png')
  assert.equal(view.button('加载更多'), undefined)
})

test('图片引用冲突必须再次确认，取消不重试，强删沿用原 expected_url', async (t) => {
  const calls = []
  const view = gallery(t, (url, { method }) => {
    if (method === 'GET') return Response.json([photo(1)], { headers: { 'X-Total-Count': '1' } })
    calls.push(url.searchParams)
    if (url.searchParams.get('force')) return new Response(null, { status: 204 })
    return Response.json({
      detail: { code: 'MEDIA_IN_USE', message: '仍有引用', posts: [sample], notes: [3, 7] },
    }, { status: 409 })
  })
  await view.flush()
  view.button('删除').onClick()
  await view.flush()
  assert.match(text(view.draw()), /2 条微动态/)
  assert.match(text(view.draw()), /《私密稿》 · 仅自己可见/)
  view.button('取消').onClick()
  assert.equal(view.button('确认强制删除'), undefined)
  assert.equal(calls.length, 1)
  view.button('删除').onClick()
  await view.flush()
  const force = view.button('确认强制删除')
  force.onClick()
  force.onClick()
  await view.flush()
  assert.deepEqual(calls.map((params) => params.get('force')), [null, null, 'true'])
  assert.ok(calls.every((params) => params.get('expected_url') === photo(1).url))
})
