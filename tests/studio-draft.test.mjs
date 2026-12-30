import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import ts from 'typescript'
import { setImmediate } from 'node:timers/promises'
import { reset, render, unmount } from './helpers/draft-hooks.mjs'
import { blankArticle, cleanSnapshots, snapshotActive, writeSnapshot } from '../src/lib/studioSnapshots.ts'

// Node 24 直接运行实际 TypeScript hook。仅替换 React 挂载与浏览器边界，不需要额外 DOM 依赖。
const source = new URL('../src/', import.meta.url).href
registerHooks({
  load(url, context, next) {
    if (!url.startsWith(source) || !url.endsWith('.tsx')) return next(url, context)
    const { outputText } = ts.transpileModule(readFileSync(new URL(url), 'utf8'), {
      compilerOptions: {
        jsx: ts.JsxEmit.ReactJSX,
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.ESNext,
      },
    })
    return { shortCircuit: true, format: 'module', source: outputText }
  },
  resolve(specifier, context, next) {
    if (context.parentURL?.startsWith(source)) {
      if (specifier === 'react')
        return { url: new URL('./helpers/draft-hooks.mjs', import.meta.url).href, shortCircuit: true }
      if (specifier.startsWith('.') && !/\.tsx?$/.test(specifier))
        specifier += existsSync(new URL(specifier + '.tsx', context.parentURL)) ? '.tsx' : '.ts'
    }
    return next(specifier, context)
  },
})
const { useArticleDraft } = await import('../src/components/studio/useArticleDraft.ts')

const start = {
  ...blankArticle,
  id: 1,
  slug: '山谷',
  title: '山谷',
  content_md: '原稿',
  created_at: '2026-12-10T00:00:00.000+00:00',
  updated_at: '2026-12-10T00:00:00.000+00:00',
}
const other = { ...start, updated_at: '2026-12-10T00:00:01.000+00:00', content_md: '另一端' }
const conflict = {
  detail: {
    code: 'VERSION_CONFLICT',
    server_updated_at: other.updated_at,
    server_post: other,
    message: '其他设备更新',
  },
}

const nativeClear = globalThis.clearTimeout
const nativeGlobals = Object.getOwnPropertyDescriptors(globalThis)
const heartbeats = new WeakMap()

function setup(t, current = start, records = new Map(), session = new Map()) {
  reset()
  const timers = new Map()
  const intervals = new Map()
  const active = heartbeats.get(records) ?? new Map()
  heartbeats.set(records, active)
  const area = (key) => key.startsWith('kumoma-studio-active:') ? active : records
  const store = {
    get length() {
      return records.size + active.size
    },
    key: (i) => [...records.keys(), ...active.keys()][i] ?? null,
    getItem: (key) => area(key).get(key) ?? null,
    setItem: (key, value) => area(key).set(key, value),
    removeItem: (key) => area(key).delete(key),
  }
  const calls = []
  const responses = []
  const props = {
    token: 'fixture',
    active: true,
    dirty: false,
    onImported() {},
    setDirty(value) {
      props.dirty = value
    },
  }
  const env = {
    sessionStorage: {
      getItem: (key) => session.get(key) ?? null,
      setItem: (key, v) => session.set(key, v),
      removeItem: (key) => session.delete(key),
    },
    window: Object.assign(new EventTarget(), {
      localStorage: store,
      setInterval(fn, delay) {
        intervals.set(fn, delay)
        return fn
      },
      clearInterval(fn) {
        intervals.delete(fn)
      },
      setTimeout(fn, delay) {
        timers.set(fn, delay)
        return fn
      },
    }),
    clearTimeout(id) {
      if (!timers.delete(id)) nativeClear(id)
    },
    document: new EventTarget(),
    confirm: () => true,
    async fetch(path, { method, body }) {
      const url = new URL(path, 'https://test.invalid')
      calls.push({ method, url, body: body && JSON.parse(body) })
      if (method === 'GET') {
        if (path === '/api/notes') return Response.json([])
        if (path.endsWith('/absent')) return Response.json({ detail: '目标不存在' }, { status: 404 })
        return Response.json(path.endsWith('/posts') ? [current] : current)
      }
      const [status, data] = responses.shift() ?? [500, {}]
      if (status === 409 && data === conflict) current = other
      if (status === 0) throw Error('network')
      if (status === 200 || status === 201) current = data
      return status === 204 ? new Response(null, { status }) : Response.json(data, { status })
    },
  }
  for (const [key, value] of Object.entries(env)) {
    const old = nativeGlobals[key]
    Object.defineProperty(globalThis, key, { value, writable: true, configurable: true })
    t.after(() => (old ? Object.defineProperty(globalThis, key, old) : delete globalThis[key]))
  }
  return {
    calls,
    props,
    records,
    responses,
    store,
    timers,
    intervals,
    active,
    session,
    model: () => render(() => useArticleDraft(props)),
    async tick(wait) {
      const timer = [...timers.keys()].find((fn) => timers.get(fn) === wait)
      assert.ok(timer, '应安排 ' + wait + 'ms 保存')
      timers.delete(timer)
      timer()
      await setImmediate()
    },
    writes: () => calls.filter(({ method }) => method !== 'GET'),
  }
}

function elements(tree, tag) {
  if (Array.isArray(tree)) return tree.flatMap((item) => elements(item, tag))
  if (!tree?.props) return []
  return tree.type === tag ? [tree.props] : elements(tree.props.children, tag)
}

test('发布表单隐式提交不公开，确认按钮保留独立提交动作，提交中锁住取消与弹窗', async () => {
  const { default: PublishDialog } = await import('../src/components/studio/PublishDialog.tsx')
  reset()
  const writes = []
  const model = {
    draft: start,
    tags: '未校对',
    async save(status) {
      writes.push(status)
    },
  }
  const dialog = () => render(() => PublishDialog({ model, setDialogDirty() {} }))
  const [form] = elements(dialog(), 'form')
  const submit = new Event('submit', { cancelable: true })
  form.onSubmit(submit)
  assert.ok(submit.defaultPrevented)
  assert.deepEqual(writes, [])
  const buttons = elements(dialog(), 'button')
  assert.ok(buttons.every((button) => button.type === 'button'))
  buttons.find((button) => button.children?.at(-1) === '确认发布').onClick()
  assert.deepEqual(writes, ['published'])
  model.busy = '保存中'
  assert.equal(dialog().props.locked, true)
  assert.ok(elements(dialog(), 'button').slice(-3).every((button) => button.disabled))
})

test('发布设置按真实状态区分保存和下线，静态归档禁止下线', async () => {
  const { default: PublishDialog } = await import('../src/components/studio/PublishDialog.tsx')
  reset()
  const model = { draft: start, tags: '', published: false, archived: false }
  const action = () => {
    const dialog = render(() => PublishDialog({ model, setDialogDirty() {} }))
    return elements(dialog, 'button').at(-2)
  }
  assert.equal(action().children.at(-1), '保存草稿')
  model.published = true
  assert.equal(action().children.at(-1), '转为草稿')
  assert.equal(action().disabled, false)
  model.archived = true
  assert.equal(action().disabled, true)
})

test('标题按 Unicode 码点去空白后校验，单字与 150 字可保存，超限保留原输入', async (t) => {
  const { model, responses, writes, tick, records } = setup(t)
  await model().edit(start.slug)
  for (const title of ['云', '🌿'.repeat(150)]) {
    model().update({ title: '  ' + title + '  ' })
    assert.equal(model().titleLength, Array.from(title).length)
    responses.push([200, { ...start, title }])
    await model().save('draft')
    assert.equal(writes().at(-1).body.title, title)
  }
  const tooLong = '云'.repeat(151)
  model().update({ title: tooLong })
  model()
  await tick(1500)
  assert.equal(JSON.parse([...records.values()][0]).draft.title, tooLong)
  await model().save('published')
  assert.equal(model().draft.title, tooLong)
  assert.match(model().message, /1–150 字/)
  assert.equal(writes().length, 2)
})

test('冲突对照显示两端不同的标题、分类、标签、摘要、系列和样式', async () => {
  const { default: VersionDialog } = await import('../src/components/studio/VersionDialog.tsx')
  reset()
  const server = {
    ...start,
    title: '另一端标题',
    category: '技术笔记',
    tags: ['云上标签'],
    summary: '概要',
    series: '随记',
    style_preset: 'night',
  }
  const dialog = render(() => VersionDialog({ local: start, server }))
  const [table] = elements(dialog, 'table')
  const rows = elements(table.children, 'tr').slice(1).map(({ children }) => children.map((c) => c.props.children))
  assert.deepEqual(rows, [
    ['标题', '山谷', '另一端标题'],
    ['分类', '随笔', '技术笔记'],
    ['标签', '未填写', '云上标签'],
    ['摘要', '未填写', '概要'],
    ['系列', '未填写', '随记'],
    ['样式', '暖茶宣纸', '典藏书笺'],
  ])
})

test('自动保存期间收到图片和 Markdown 均提示重试，释放锁后允许接收文件', async (t) => {
  const { model, writes } = setup(t)
  const alerts = []
  document.addEventListener('kumoma:toast', (e) => alerts.push(e.detail))
  assert.equal(model().begin('autosave'), true)
  assert.equal(model().begin('upload'), false)
  await model().loadMarkdown([new File(['本地文档'], 'sample.md')])
  assert.equal(alerts.length, 2)
  for (const alert of alerts) {
    assert.match(alert.title, /自动保存/)
    assert.match(alert.detail, /重新粘贴/)
  }
  assert.equal(writes().length, 0)
  model().end()
  assert.equal(model().begin('upload'), true)
  model().end()
})

test('选择的最新保存状态决定冲突覆盖请求，取消和后台重试均不写入', async (t) => {
  for (const [initial, latest] of [
    ['published', 'draft'],
    ['draft', 'published'],
  ]) {
    const { model, responses, writes } = setup(t)
    await model().edit(start.slug)
    model().update({ content_md: '我要保留的正文' })
    responses.push([409, conflict], [200, { ...other, status: latest }])
    await model().save(initial)
    assert.equal(model().conflict.intent, initial)
    model().setComparing(false)
    await model().save('draft', 'auto')
    assert.equal(model().comparing, false)
    assert.equal(writes().length, 1)
    await model().save(latest)
    const review = model()
    assert.equal(review.comparing, true)
    assert.equal(review.conflict.intent, latest)
    assert.equal(writes().length, 1)
    await review.save(review.conflict.intent, 'overwrite')
    const sent = writes()
    assert.equal(sent.length, 2)
    assert.equal(sent[1].method, 'PUT')
    assert.equal(sent[1].body.status, latest)
    assert.equal(sent[1].body.expected_updated_at, other.updated_at)
    assert.equal(sent[1].body.content_md, '我要保留的正文')
    assert.equal(model().conflict, null)
  }
})

test('受管媒体失效时保留正文、发布设置和快照，不误报版本冲突，修正后可重试', async (t) => {
  const { model, responses, records } = setup(t)
  await model().edit(start.slug)
  const draft = { ...model().draft, content_md: '仍在编辑的正文', cover: '/uploads/old.webp', summary: '新摘要' }
  const message = '部分引用的图床文件已失效或正在删除，请重新上传或移除后再保存'
  responses.push([409, { detail: { code: 'MEDIA_UNAVAILABLE', message } }])
  await model().save('published', 'manual', { draft, tags: '新标签' })
  assert.equal(model().message, message)
  assert.equal(model().conflict, null)
  assert.equal(model().draft.summary, '新摘要')
  assert.equal(model().draft.cover, draft.cover)
  assert.ok([...records.values()].some((value) => value.includes(draft.content_md)))
  responses.push([200, { ...start, ...draft, cover: null, status: 'published' }])
  assert.ok(await model().save('published', 'manual', { draft: { ...draft, cover: null }, tags: '新标签' }))
})

test('文章库删除携带清单版本，遇 409 自动刷新并等待再次确认', async (t) => {
  const { model, responses, writes } = setup(t)
  model()
  await setImmediate()
  const list = model()
  responses.push([409, conflict], [204])
  await list.remove(list.entries[0])
  await setImmediate()
  assert.equal(writes().length, 1)
  assert.equal(writes()[0].url.searchParams.get('expected_updated_at'), start.updated_at)
  assert.match(model().message, /更新/)
  const refreshed = model().entries[0]
  assert.equal(refreshed.updated_at, other.updated_at)
  await model().remove(refreshed)
  assert.equal(writes()[1].url.searchParams.get('expected_updated_at'), other.updated_at)
})

test('版本冲突叠加 Slug 占用或字段错误，保留正文与设置，修正后可继续覆盖', async (t) => {
  const { model, responses, writes } = setup(t)
  await model().edit(start.slug)
  const local = { ...model().draft, content_md: '保留正文', slug: 'taken', summary: '本地摘要' }
  const fields = { draft: local, tags: '本地标签' }
  responses.push([409, conflict], [409, { detail: 'Slug 已占用' }], [422, { detail: '字段错误' }])
  await model().save('published', 'manual', fields)
  for (const reason of ['Slug 已占用', '字段错误']) {
    await model().save('published', 'overwrite')
    assert.equal(model().message, reason)
    assert.equal(model().draft.summary, local.summary)
    assert.equal(model().draft.content_md, local.content_md)
    assert.equal(model().conflict.server.updated_at, other.updated_at)
  }
  const fixed = { ...local, slug: 'available' }
  responses.push([200, { ...other, ...fixed, status: 'published' }])
  await model().save('published', 'manual', { ...fields, draft: fixed })
  await model().save('published', 'overwrite')
  const sent = writes().at(-1)
  assert.equal(sent.url.pathname, '/api/studio/posts/' + encodeURIComponent(start.slug))
  assert.equal(sent.body.slug, fixed.slug)
  assert.equal(sent.body.content_md, fixed.content_md)
  assert.deepEqual(sent.body.tags, ['本地标签'])
  assert.equal(model().conflict, null)
})

test('放弃/取消/载入失败/导入失败均只在明确成功切换后清理本实例，下一稿继续写快照', async (t) => {
  const { model, records, tick } = setup(t)
  await model().edit('')
  model().update({ title: '一稿' })
  model()
  await tick(1500)
  const old = [...records.entries()]
  assert.equal(old.length, 1)
  globalThis.confirm = () => false
  assert.equal(model().leave(), false)
  globalThis.confirm = () => true
  await model().edit('absent')
  assert.deepEqual([...records], old)
  await model().loadMarkdown([new File(['---\ntitle: [\n---\n旧'], 'bad.md')])
  assert.deepEqual([...records], old)
  assert.equal(model().draft.title, '一稿')
  assert.equal(model().leave(), true)
  assert.equal(records.size, 0)
  assert.equal(model().snapshot, null)
  model().update({ title: '二稿' })
  model()
  await tick(1500)
  assert.equal(records.size, 1)
  assert.notEqual([...records.keys()][0], old[0][0])
  assert.equal(JSON.parse([...records.values()][0]).draft.title, '二稿')
  await model().loadMarkdown([new File(['# 三稿\n\n新内容'], 'third.md')])
  assert.equal(records.size, 0)
  assert.equal(model().draft.title, '三稿')
})

test('另一端改名或删除后保留快照，只有显式另存才 POST 独立草稿', async (t) => {
  const { model, records, responses, writes } = setup(t)
  await model().edit(start.slug)
  model().update({ content_md: '保留这段' })
  responses.push([404, { detail: '不存在' }], [201, { ...start, slug: 'new' }])
  await model().save('published')
  assert.ok(model().missing)
  assert.equal(JSON.parse([...records.values()][0]).draft.content_md, '保留这段')
  await model().save('published', 'copy')
  await model().save('draft', 'auto')
  assert.equal(writes().length, 1)
  await model().save('draft', 'copy')
  const copy = writes()[1]
  assert.equal(copy.method, 'POST')
  assert.equal(copy.url.pathname, '/api/studio/posts')
  assert.notEqual(copy.body.slug, start.slug)
  assert.equal(copy.body.status, 'draft')
  assert.equal(copy.body.content_md, '保留这段')
  assert.equal(copy.body.expected_updated_at, undefined)
  assert.equal(model().missing, false)
  assert.equal(records.size, 0)
})

test('P1-13 发布设置遇到媒体冲突或存储失败时，取消不污染草稿和本机快照', async (t) => {
  for (const status of [409, 500]) {
    for (const edited of [false, true]) {
      const { model, props, responses, records } = setup(t)
      await model().edit(start.slug)
      if (edited) model().update({ content_md: '已编辑正文' })
      props.settingsOpen = true
      const current = model().draft
      const draft = { ...current, cover: '/uploads/not-available.webp', summary: '只在弹窗中' }
      responses.push([status, { detail: status === 409
        ? { code: 'MEDIA_UNAVAILABLE', message: '移除后再保存' } : '失败' }])
      await model().save('published', 'manual', { draft, tags: '未确认' })
      assert.match(model().message, status === 409 ? /移除后再保存/ : /未确认/)
      props.settingsOpen = false
      assert.deepEqual(model().draft, current)
      assert.equal(props.dirty, edited)
      assert.doesNotMatch([...records.values()].join(''), /not-available|只在弹窗中|未确认/)
      if (edited) assert.match([...records.values()].join(''), /已编辑正文/)
      else assert.equal(records.size, 0)
    }
  }
})

test('P1-13 旧令牌的 401 迟于重登返回，不锁死自动保存', async (t) => {
  const { model, props, responses, tick } = setup(t)
  await model().edit(start.slug)
  model().update({ content_md: '应保留' })
  const pending = Promise.withResolvers()
  const original = globalThis.fetch
  globalThis.fetch = (path, opts) => opts.method === 'PUT' ? pending.promise : original(path, opts)
  const wait = model().save('draft')
  props.token = 'new-session'
  model()
  pending.resolve(Response.json({ detail: '旧会话' }, { status: 401 }))
  await wait
  globalThis.fetch = original
  assert.equal(model().draft.content_md, '应保留')
  assert.equal(model().status, '等待自动保存')
  responses.push([200, { ...other, content_md: '应保留' }])
  await tick(3000)
  assert.equal(model().version, other.updated_at)
  assert.equal(props.dirty, false)
})

test('P1-13 冲突时拉取遇 401 留待重登，404 保留本地正文改为另存副本', async (t) => {
  const { model, props, responses, records } = setup(t)
  await model().edit(start.slug)
  model().update({ content_md: '本地独有' })
  responses.push([409, conflict])
  await model().save('draft')
  const original = globalThis.fetch
  let status = 401
  globalThis.fetch = async (path, opts) => path.endsWith('/posts') ? original(path, opts)
    : Response.json({ detail: '无法读取' }, { status })
  await model().pull()
  assert.equal(model().busy, '')
  assert.equal(model().comparing, true)
  assert.equal(model().conflict.server.updated_at, other.updated_at)
  assert.equal(model().draft.content_md, '本地独有')
  props.token = 'another'
  status = 404
  await model().pull()
  assert.equal(model().missing, true)
  assert.equal(model().conflict, null)
  assert.equal(model().draft.content_md, '本地独有')
  assert.equal(model().version, start.updated_at)
  assert.equal(props.dirty, true)
  assert.match([...records.values()].join(''), /本地独有/)
})

test('401 后重登只恢复草稿 PUT，已发布的文章与未确认发布意图均不重发', async (t) => {
  for (const status of ['draft', 'published']) {
    const { model, props, responses, writes, tick, timers } = setup(t, { ...start, status })
    await model().edit(start.slug)
    model().update({ content_md: '本地修改' })
    props.settingsOpen = true
    responses.push([401, { detail: '重新登录' }], [200, other])
    await model().save('published', 'manual', { draft: { ...model().draft, summary: '待确认' }, tags: '' })
    props.active = false
    model()
    props.active = true
    props.token = 'refreshed'
    model()
    model()
    assert.ok(![...timers.values()].includes(3000), '发布设置打开时禁止恢复自动提交')
    props.settingsOpen = false
    model()
    if (status === 'draft') {
      await tick(3000)
      assert.equal(writes().length, 2)
      assert.equal(writes()[1].body.status, 'draft')
      assert.equal(writes()[1].body.summary, start.summary)
      assert.equal(writes()[1].body.expected_updated_at, start.updated_at)
    } else {
      assert.ok(![...timers.values()].includes(3000))
      assert.equal(writes().length, 1)
    }
  }
})

test('503 / 断网时保存带基线的快照，刷新恢复后仍用旧版本核对，绝不盲目覆盖', async (t) => {
  for (const status of [503, 0]) {
    const tab = setup(t)
    await tab.model().edit(start.slug)
    tab.model().update({ content_md: '离线编辑' })
    tab.responses.push([status, { detail: '未确认' }])
    tab.model()
    await tab.tick(3000)
    assert.match(tab.model().message, /变更暂存本机/)
    const saved = JSON.parse([...tab.records.values()][0])
    assert.equal(saved.baseUpdatedAt, start.updated_at)
    assert.equal(saved.draft.content_md, '离线编辑')
    const fresh = setup(t, other, tab.records)
    await fresh.model().edit(start.slug)
    fresh.model().restore(fresh.model().snapshot)
    fresh.responses.push([409, conflict])
    await fresh.model().save('draft')
    assert.equal(fresh.writes()[0].body.expected_updated_at, start.updated_at)
    assert.equal(fresh.model().conflict.server.content_md, other.content_md)
    assert.equal(fresh.model().draft.content_md, '离线编辑')
  }
})

test('微动态慢响应期间整个表单锁定，连点只提交一次，失败后保留文字和配图', async (t) => {
  const { default: NoteDesk } = await import('../src/components/studio/NoteDesk.tsx')
  const { props, responses, writes } = setup(t)
  const form = () => render(() => NoteDesk(props)).props.children[0].props
  const fields = { content: '慢慢写', image: '/images/a.png' }
  const currentTarget = {
    reset() {
      fields.content = ''
    },
  }
  const submit = { currentTarget, preventDefault() {} }
  const original = globalThis.FormData
  globalThis.FormData = class {
    [Symbol.iterator]() {
      return Object.entries(fields)[Symbol.iterator]()
    }
  }
  t.after(() => {
    globalThis.FormData = original
  })
  const inputs = () => form().children.props.children.filter((child) => child?.type === 'label')
  inputs()
    .at(-1)
    .props.children[1].props.onChange({ target: { value: fields.image } })
  form().onChange()
  assert.equal(props.dirty, true)
  responses.push([503, { detail: '稍后重试' }], [201, fields])
  const send = form().onSubmit
  send(submit)
  send(submit)
  assert.equal(form().children.props.disabled, true)
  await setImmediate()
  assert.equal(writes().length, 1)
  assert.equal(form().children.props.disabled, false)
  assert.equal(inputs().at(-1).props.children[1].props.value, fields.image)
  assert.equal(fields.content, '慢慢写')
  assert.equal(props.dirty, true)
  form().onSubmit(submit)
  await setImmediate()
  assert.equal(writes()[1].body.content, '慢慢写')
  assert.equal(fields.content, '')
  assert.equal(props.dirty, false)
})

test('纸笺、评论、图床和微动态操作提交当前行的完整身份，过期后自动刷新', async (t) => {
  const { default: Moderation } = await import('../src/components/studio/Moderation.tsx')
  const { default: NoteDesk } = await import('../src/components/studio/NoteDesk.tsx')
  const { props } = setup(t)
  const calls = []
  const row = {
    id: 4,
    created_at: start.created_at,
    content: '记录',
    nickname: '读者',
    mood: '晴',
    mime_type: 'image/png',
    filename: 'photo.png',
    url: 'https://cdn.invalid/photo.png?a=2&b=1',
  }
  globalThis.fetch = async (path, { method }) => {
    calls.push({ path, method })
    return method === 'GET' ? Response.json([row]) : Response.json({ detail: '列表过期' }, { status: 409 })
  }
  function buttons(node) {
    if (Array.isArray(node)) return node.flatMap(buttons)
    if (node?.type === 'button') return [node.props]
    return node?.props?.children ? buttons(node.props.children) : []
  }
  for (const [component, paths] of [
    [Moderation, ['guestbook/4/pin', 'guestbook/4', 'comments/4', 'media/4']],
    [NoteDesk, ['notes/4']],
  ]) {
    reset()
    const page = () => render(() => component(props))
    page()
    await setImmediate()
    const tasks = buttons(page()).filter((p) => /置顶|删除/.test(p.children?.at(-1)))
    assert.equal(tasks.length, paths.length)
    for (const [i, path] of paths.entries()) {
      calls.length = 0
      tasks[i].onClick()
      if (component === Moderation) tasks[i].onClick()
      await setImmediate()
      assert.equal(calls.filter((c) => c.method !== 'GET').length, 1)
      const url = new URL(calls[0].path, 'https://test.invalid')
      assert.equal(url.pathname, '/api/studio/' + path)
      assert.equal(calls[0].method, path.endsWith('pin') ? 'PATCH' : 'DELETE')
      if (path.startsWith('media')) assert.equal(url.searchParams.get('expected_url'), row.url)
      else assert.equal(url.searchParams.get('expected_created_at'), row.created_at)
      assert.equal(calls[1].method, 'GET')
    }
  }
})

test('跨标签跳过不会删除，恢复后写入与离开都不能清除另一标签的更新版本', async (t) => {
  const mine = setup(t)
  await mine.model().edit('')
  mine.model().update({ title: '第一标签' })
  mine.model()
  await mine.tick(1500)
  const initial = [...mine.records]
  const second = setup(t, start, mine.records)
  await second.model().edit('')
  assert.equal(second.model().snapshot.draft.title, '第一标签')
  second.model().discard()
  assert.equal(second.model().snapshot, null)
  assert.deepEqual([...mine.records], initial)
  await second.model().edit('')
  second.model().restore(second.model().snapshot)
  // 相同毫秒、相同写入槽，第一标签在第二标签保存前写入了更新的修订。
  const [key, raw] = initial[0]
  const newer = JSON.parse(raw)
  newer.revision++
  newer.draft.title = '第一标签新修订'
  mine.records.set(key, JSON.stringify(newer))
  second.model().update({ title: '第二标签' })
  second.model()
  await second.tick(1500)
  assert.equal(mine.records.size, 2)
  assert.ok(second.model().leave())
  assert.deepEqual([...mine.records], [[key, JSON.stringify(newer)]])
})

test('活跃来源的同修订在第二标签恢复、立即放弃或写入后放弃时都完整保留', async (t) => {
  for (const persisted of [false, true]) {
    const a = setup(t)
    await a.model().edit('')
    a.model().update({ title: 'A', content_md: '唯一原稿' })
    a.model()
    await a.tick(1500)
    const initial = [...a.records]
    const b = setup(t, start, a.records)
    await b.model().edit('')
    b.model().restore(b.model().snapshot)
    b.model()
    if (persisted) {
      await b.tick(1500)
      assert.equal(b.records.size, 2)
    }
    assert.ok(b.model().leave())
    assert.deepEqual([...a.records], initial)
    assert.equal(a.active.size, 1)
    assert.equal(b.intervals.size, 0)
    const refreshed = setup(t, start, a.records)
    await refreshed.model().edit('')
    assert.equal(refreshed.model().snapshot.draft.content_md, '唯一原稿')
  }
})

test('意外丢失己方快照时补写最新正文，恢复失败时撤下已保存状态', async (t) => {
  const { model, records, store, tick } = setup(t)
  await model().edit('')
  model().update({ title: '原稿' })
  model()
  await tick(1500)
  const [key] = records.keys()
  model().update({ content_md: '新的输入' })
  model()
  const remove = () => {
    records.delete(key)
    window.dispatchEvent(Object.assign(new Event('storage'), { key }))
  }
  remove()
  assert.equal(JSON.parse(records.get(key)).draft.content_md, '新的输入')
  store.setItem = () => {
    throw new DOMException('full', 'QuotaExceededError')
  }
  remove()
  assert.match(model().status, /快照失败/)
})

test('快照心跳续期，过期后允许接管并可清理，页面退出取消计时', async (t) => {
  const { model, active, store, intervals, tick } = setup(t)
  await model().edit('')
  model().update({ title: '心跳' })
  model()
  await tick(1500)
  const [[key, stamp]] = active
  const id = key.split(':').at(-1)
  const [[renew, delay]] = intervals
  assert.equal(delay, 15000)
  assert.equal(snapshotActive(id, store, Number(stamp) + 44999), true)
  assert.equal(snapshotActive(id, store, Number(stamp) + 45000), false)
  cleanSnapshots(store, Number(stamp) + 45000)
  assert.equal(active.size, 0)
  renew()
  assert.equal(snapshotActive(id), true)
  window.dispatchEvent(new Event('pagehide'))
  assert.equal(active.size, 0)
  assert.equal(intervals.size, 0)
  window.dispatchEvent(new Event('pageshow'))
  assert.equal(snapshotActive(id), true)
  unmount()
  assert.equal(active.size, 0)
})

test('后退确认或卸载使在途保存失效，迟到的 503 不得重新写回快照', async (t) => {
  for (const mode of ['discard', 'unmount']) {
    const { model, records } = setup(t)
    await model().edit(start.slug)
    model().update({ content_md: '用户离开后不写回' })
    const delayed = Promise.withResolvers()
    globalThis.fetch = () => delayed.promise
    const pending = model().save('draft', 'auto')
    if (mode === 'unmount') unmount()
    else document.dispatchEvent(new Event('kumoma:discard-draft'))
    delayed.resolve(Response.json({}, { status: 503 }))
    await pending
    assert.equal(records.size, 0)
  }
})

test('换页期间暂停自动保存，取消后按正常策略继续写入', async (t) => {
  const { model, props, timers, tick, records } = setup(t)
  await model().edit('')
  model().update({ title: '暂存的稿件' })
  model()
  props.navigating = true
  model()
  assert.equal(timers.size, 0)
  props.navigating = false
  model()
  await tick(1500)
  assert.equal(records.size, 1)
})

test('冲突对话框从详情接口拉取最新修订，失败时明确提示回退，后续保存携带对应版本', async (t) => {
  for (const fail of [false, true]) {
    const { model, responses, writes } = setup(t)
    await model().edit(start.slug)
    model().update({ content_md: '本机' })
    responses.push([409, conflict])
    await model().save('draft')
    const v3 = { ...other, content_md: '第三稿', updated_at: '2026-12-10T00:00:03.000+00:00' }
    const original = globalThis.fetch
    const details = []
    globalThis.fetch = async (path, init) => {
      if (init.method !== 'GET' || path.endsWith('/posts')) return original(path, init)
      details.push(decodeURI(path))
      return fail ? Response.json({}, { status: 503 }) : Response.json(v3)
    }
    await model().pull()
    assert.deepEqual(details, ['/api/studio/posts/' + start.slug])
    const expected = fail ? other : v3
    assert.equal(model().draft.content_md, expected.content_md)
    assert.equal(model().version, expected.updated_at)
    assert.equal(model().message.includes('冲突时'), fail)
    responses.push([409, conflict])
    await model().save('draft')
    assert.equal(writes().at(-1).body.expected_updated_at, expected.updated_at)
    assert.ok(model().conflict)
  }
})

async function stranded(t) {
  const first = setup(t)
  await first.model().edit('')
  first.model().update({ title: '待恢复', content_md: '一行正文' })
  first.model()
  await first.tick(1500)
  window.dispatchEvent(new Event('pagehide'))
  const fresh = setup(t, start, first.records)
  await fresh.model().edit('')
  assert.equal(fresh.model().canDiscardSnapshot, false)
  return fresh
}

test('关闭后新标签恢复新稿，保存或发布成功后不再出现同一份快照', async (t) => {
  for (const status of ['draft', 'published']) {
    const { model, responses, records, writes } = await stranded(t)
    const notices = []
    document.addEventListener('kumoma:toast', (event) => notices.push(event.detail.title))
    model().restore(model().snapshot)
    responses.push([201, { ...start, ...model().draft, slug: '待恢复', status }])
    assert.equal(await model().save(status), true)
    assert.equal(model().status, status === 'draft' ? '草稿已保存' : '文章已发布')
    assert.deepEqual(notices, [], '编辑态用底栏实时反馈，不再浮层遮住正文')
    assert.equal(writes()[0].body.content_md, '一行正文')
    assert.equal(records.size, 0)
    assert.ok(model().leave())
    await model().edit('')
    assert.equal(model().snapshot, null)
  }
})

test('新标签恢复后写入新快照替换旧副本，独立新稿仍保留自己的写入槽', async (t) => {
  const fresh = await stranded(t)
  fresh.model().restore(fresh.model().snapshot)
  fresh.model().update({ title: '修改稿' })
  fresh.model()
  await fresh.tick(1500)
  assert.equal(fresh.records.size, 1)
  const next = setup(t, start, fresh.records)
  await next.model().edit('')
  next.model().discard()
  next.model().update({ title: '独立新稿' })
  next.model()
  await next.tick(1500)
  assert.deepEqual(
    [...fresh.records.values()].map((raw) => JSON.parse(raw).draft.title),
    ['修改稿', '独立新稿'],
  )
  assert.ok(next.model().leave())
  assert.equal(fresh.records.size, 1)
})

test('历史快照可以取消或确认删除，确认期间他人写入的更新版本不受影响', async (t) => {
  for (const changed of [false, true]) {
    const { model, records } = await stranded(t)
    const saved = model().snapshot
    globalThis.confirm = () => false
    model().deleteSnapshot()
    assert.equal(model().snapshot, saved)
    assert.equal(records.size, 1)
    globalThis.confirm = () => {
      if (changed) {
        const [[key, raw]] = records
        records.set(key, JSON.stringify({ ...JSON.parse(raw), revision: saved.revision + 1 }))
      }
      return true
    }
    model().deleteSnapshot()
    assert.equal(records.size, changed ? 1 : 0)
    await model().edit('')
    assert.equal(model().snapshot?.revision, changed ? saved.revision + 1 : undefined)
  }
})

test('恢复后未到 1.5 秒即刷新，连续两次仍保留快照归属', async (t) => {
  const fresh = await stranded(t)
  fresh.model().restore(fresh.model().snapshot)
  for (let i = 0; i < 2; i++) {
    window.dispatchEvent(new Event('pagehide'))
    const reloaded = setup(t, start, fresh.records, fresh.session)
    await reloaded.model().edit('')
    assert.equal(reloaded.model().canDiscardSnapshot, true)
  }
})

test('先打开新稿再收到远端列表，只为未编辑的新稿补查孤儿快照，不打断用户输入', async (t) => {
  for (const editing of [false, true]) {
    const { model, store } = setup(t)
    const data = { version: 1, baseUpdatedAt: null, tags: '', savedAt: Date.now(), revision: 1 }
    for (const [id, slug] of [
      ['deleted', '旧文'],
      ['current', start.slug],
      ['new', ''],
    ]) {
      assert.ok(
        writeSnapshot(slug, { ...data, draft: { ...blankArticle, title: id }, instanceId: id }, store),
      )
    }
    await model().edit('')
    assert.equal(model().snapshot.draft.title, 'new')
    if (editing) model().update({ title: '正在写' })
    await setImmediate()
    model()
    if (editing) {
      assert.equal(model().snapshot, null)
      assert.equal(model().draft.title, '正在写')
    } else {
      assert.equal(model().snapshot.draft.title, 'new')
      assert.deepEqual(
        model().choices.map((s) => s.draft.title),
        ['new', 'deleted'],
      )
    }
  }
})

test('私密稿编辑只写本机快照，恢复和主动保存保留状态、次专栏、来源键', async (t) => {
  const current = {
    ...start, status: 'private', columns: ['随笔', '数学'],
    source_platform: 'csdn', source_id: 'test-001',
  }
  const first = setup(t, current)
  await first.model().edit(current.slug)
  first.model().update({ content_md: '本地改动' })
  first.model()
  await first.tick(1500)
  await first.model().save('draft', 'auto')
  assert.equal(first.writes().length, 0)
  window.dispatchEvent(new Event('pagehide'))
  const again = setup(t, current, first.records, first.session)
  await again.model().edit(current.slug)
  again.model().restore(again.model().snapshot)
  const draft = again.model().draft
  assert.equal(draft.content_md, '本地改动')
  assert.equal(draft.status, 'private')
  again.responses.push([200, { ...current, ...draft }])
  await again.model().save(draft.status)
  const [request] = again.writes()
  assert.equal(request.method, 'PUT')
  assert.equal(request.body.status, 'private')
  assert.deepEqual(request.body.columns, current.columns)
  assert.equal(request.body.source_id, current.source_id)
  assert.equal(request.body.source_platform, current.source_platform)
  assert.equal(again.records.size, 0)
})

test('已发布改私密先确认，静态归档禁止该操作', async (t) => {
  for (const has_source of [false, true]) {
    const { model, writes, responses } = setup(t, { ...start, status: 'published', has_source })
    await model().edit(start.slug)
    await setImmediate()
    globalThis.confirm = () => assert.fail('发布流程不能调用原生 confirm')
    await model().save('private')
    assert.equal(writes().length, 0)
    if (has_source) {
      assert.match(model().message, /静态归档/)
      await model().save('private', 'manual', undefined, true)
      assert.equal(writes().length, 0)
    } else {
      assert.match(model().message, /请先确认/)
      responses.push([200, { ...start, status: 'private' }])
      await model().save('private', 'manual', undefined, true)
      assert.equal(writes()[0].body.status, 'private')
      assert.equal(model().draft.status, 'private')
    }
  }
})

test('另一标签刚公开的稿件，旧草稿覆盖下线也必须先确认并携带对照版本', async (t) => {
  const { model, responses, writes } = setup(t)
  globalThis.confirm = () => assert.fail('版本覆盖不能使用原生 confirm')
  await model().edit(start.slug)
  model().update({ content_md: '继续打磨' })
  const server = { ...other, status: 'published' }
  responses.push([409, { detail: { ...conflict.detail, server_post: server } }])
  await model().save('draft')
  assert.ok(model().comparing)
  await model().save('draft', 'overwrite')
  assert.equal(writes().length, 1)
  assert.match(model().message, /先确认/)
  responses.push([200, { ...server, status: 'draft' }])
  await model().save('draft', 'overwrite', undefined, true)
  assert.equal(writes()[1].body.expected_updated_at, server.updated_at)
  assert.equal(writes()[1].body.content_md, '继续打磨')
  assert.equal(writes()[1].body.status, 'draft')
  assert.equal(model().conflict, null)
})

test('同一文章列表换令牌重拉时，静态归档标记与草稿限制不闪断', async (t) => {
  const { model, props, writes } = setup(t, { ...start, status: 'published', has_source: true })
  await model().edit(start.slug)
  await setImmediate()
  assert.equal(model().archived, true)
  props.token = 'another'
  model()
  assert.equal(model().archived, true)
  await model().save('draft')
  assert.equal(writes().length, 0)
})

test('刷新恢复后先写新实例再清旧修订，连续刷新不积累重复快照', async (t) => {
  const first = setup(t)
  await first.model().edit('')
  first.model().update({ title: '第一次' })
  first.model()
  await first.tick(1500)
  const old = [...first.records]
  window.dispatchEvent(new Event('pagehide'))
  const next = setup(t, start, first.records, first.session)
  await next.model().edit('')
  assert.ok(next.model().canDiscardSnapshot)
  next.model().restore(next.model().snapshot)
  const write = next.store.setItem
  next.store.setItem = () => {
    throw new DOMException('full', 'QuotaExceededError')
  }
  next.model().update({ title: '第二次' })
  next.model()
  await next.tick(1500)
  assert.deepEqual([...next.records], old)
  assert.match(next.model().message, /已满/)
  next.store.setItem = write
  next.model().update({ title: '第三次' })
  next.model()
  await next.tick(1500)
  assert.equal(next.records.size, 1)
  assert.equal(JSON.parse([...next.records.values()][0]).draft.title, '第三次')
  window.dispatchEvent(new Event('pagehide'))
  const last = setup(t, start, next.records, next.session)
  await last.model().edit('')
  assert.equal(last.model().snapshot.draft.title, '第三次')
  assert.equal(last.model().choices.length, 1)
  last.model().discard()
  assert.equal(last.records.size, 0)
})

test('已存草稿标题被清空或超长时 1.5 秒只写本机，修复标题后 3 秒同步最新正文并清理快照', async (t) => {
  const { model, tick, timers, writes, records, responses } = setup(t)
  await model().edit(start.slug)
  for (const [title, reason, body] of [
    ['', '缺少标题', '刚写下的段落'],
    ['云'.repeat(151), '标题超长', '更长一点的正文'],
    ['  ', '缺少标题', '继续完善的最终稿'],
  ]) {
    model().update({ title, content_md: body })
    assert.equal(model().status, reason + '，待暂存本机')
    assert.deepEqual([...timers.values()], [1500])
    await tick(1500)
    assert.equal(model().status, reason + '，已暂存本机')
    assert.equal(writes().length, 0)
    assert.equal(records.size, 1)
    const snapshot = JSON.parse([...records.values()][0])
    assert.equal(snapshot.draft.title, title)
    assert.equal(snapshot.draft.content_md, body)
    assert.equal(snapshot.baseUpdatedAt, start.updated_at)
  }
  model().update({ title: '修订后' })
  assert.equal(model().status, '等待自动保存')
  assert.deepEqual([...timers.values()], [3000])
  assert.equal(records.size, 1)
  responses.push([200, { ...other, ...model().draft }])
  await tick(3000)
  assert.equal(writes().length, 1)
  assert.equal(writes()[0].method, 'PUT')
  assert.equal(writes()[0].body.content_md, '继续完善的最终稿')
  assert.equal(writes()[0].body.title, '修订后')
  assert.equal(records.size, 0)
  assert.equal(model().status, '已自动保存')
})

test('非阻断导入提示仅在当前界面显示，快照和后端载荷不含 warnings', async (t) => {
  const { model, records, tick, writes } = setup(t)
  const messages = []
  document.addEventListener('kumoma:toast', (e) => messages.push(e.detail))
  await model().loadMarkdown([new File(['---\ncover: ./img.png\n---\n正文'], 'paper.md')])
  assert.equal(model().draft.cover, null)
  assert.equal(model().draft.content_md, '正文')
  assert.match(messages.at(-1).detail, /cover/)
  assert.ok(!('warnings' in model().draft))
  await tick(1500)
  assert.ok(records.size > 0)
  assert.doesNotMatch(JSON.stringify([...records]), /warnings/)
  await model().save('draft')
  assert.equal(writes()[0].body.content_md, '正文')
  assert.ok(!('warnings' in writes()[0].body))
})

test('YAML 失败保留原稿和候选文件，明确按纯正文导入后保留分隔线，取消或换稿清空候选', async (t) => {
  const { model, records, tick, writes } = setup(t)
  const { MarkdownRetry } = await import('../src/components/studio/ArticleLibrary.tsx')
  const source = '---\n\n这是一条分隔线。\n\n## 下一节\n第二段。\n'
  const file = new File([source], '分隔线与留白.md')
  await model().edit('')
  model().update({ title: '旧稿', content_md: '要保留的正文' })
  model()
  await tick(1500)
  const previous = [...records]
  await model().loadMarkdown([file])
  assert.equal(model().headerError.file, file)
  assert.match(model().headerError.message, /YAML/)
  assert.equal(model().draft.title, '旧稿')
  const retry = () => elements(MarkdownRetry({ model: model() }), 'button')[0]
  assert.equal(retry().children, '按纯正文导入')
  globalThis.confirm = () => false
  retry().onClick()
  assert.equal(model().headerError.file, file)
  assert.deepEqual([...records], previous)
  globalThis.confirm = () => true
  retry().onClick()
  await setImmediate()
  assert.equal(model().headerError, null)
  assert.equal(model().draft.content_md, source)
  assert.equal(model().draft.title, '分隔线与留白')
  assert.equal(writes().length, 0)
  await model().loadMarkdown([file])
  model().dismissHeaderError()
  assert.equal(model().headerError, null)
  await model().loadMarkdown([file])
  await model().edit(start.slug)
  assert.equal(model().headerError, null)
  await model().loadMarkdown([new File(['xxx'], 'bad.txt')])
  assert.equal(model().headerError, null)
})
