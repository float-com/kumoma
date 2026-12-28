import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import ts from 'typescript'
import { setImmediate } from 'node:timers/promises'
import { reset, render } from './helpers/draft-hooks.mjs'
import { blankArticle, writeSnapshot } from '../src/lib/studioSnapshots.ts'

// Node 24 直接运行实际 TypeScript hook。仅替换 React 挂载与浏览器边界，不需要额外 DOM 依赖。
const source = new URL('../src/', import.meta.url).href
registerHooks({
  load(url, context, next) {
    if (!['NoteDesk', 'Moderation'].some((name) => url === source + 'components/studio/' + name + '.tsx'))
      return next(url, context)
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
      if (specifier.startsWith('.') && !specifier.endsWith('.ts')) specifier += '.ts'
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

function setup(t, current = start, records = new Map(), session = new Map()) {
  reset()
  const timers = new Map()
  const store = {
    get length() {
      return records.size
    },
    key: (i) => [...records.keys()][i] ?? null,
    getItem: (key) => records.get(key) ?? null,
    setItem: (key, value) => records.set(key, value),
    removeItem: (key) => records.delete(key),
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

async function stranded(t) {
  const first = setup(t)
  await first.model().edit('')
  first.model().update({ title: '待恢复', content_md: '一行正文' })
  first.model()
  await first.tick(1500)
  const fresh = setup(t, start, first.records)
  await fresh.model().edit('')
  assert.equal(fresh.model().canDiscardSnapshot, false)
  return fresh
}

test('关闭后新标签恢复新稿，保存或发布成功后不再出现同一份快照', async (t) => {
  for (const status of ['draft', 'published']) {
    const { model, responses, records, writes } = await stranded(t)
    model().restore(model().snapshot)
    responses.push([201, { ...start, ...model().draft, slug: '待恢复', status }])
    assert.equal(await model().save(status), true)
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
