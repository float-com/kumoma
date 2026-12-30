import test from 'node:test'
import assert from 'node:assert/strict'
import { mount, mockGlobals, walk, text } from './helpers/components.mjs'
import { unmount } from './helpers/draft-hooks.mjs'
import { blankArticle } from '../src/lib/studioSnapshots.ts'

const { default: VersionDialog } = await import('../src/components/studio/VersionDialog.tsx')
const { default: NoteDesk } = await import('../src/components/studio/NoteDesk.tsx')
const { default: PublishDialog } = await import('../src/components/studio/PublishDialog.tsx')
const { default: Moderation } = await import('../src/components/studio/Moderation.tsx')

test('仅原文、迁移来源、网址或发布状态有变化时，冲突表分别展示两版值', () => {
  const local = { ...blankArticle, slug: 'a', original_url: '/works/', migrated_from: 'CSDN' }
  for (const [key, value, expected] of [
    ['original_url', '/blog/', ['原文链接', '/works/', '/blog/']],
    ['migrated_from', 'Other', ['迁移来源', 'CSDN', 'Other']],
    ['slug', 'b', ['网址路径', 'a', 'b']],
    ['status', 'published', ['发布状态', '草稿', '已发布']],
  ]) {
    const server = { ...local, [key]: value }
    const view = mount(() => VersionDialog({ local, server }))
    const rows = walk(view.draw()).filter((n) => n.type === 'tr')
    assert.equal(rows.length, 2)
    assert.deepEqual(rows[1].props.children.map(text), expected)
  }
})

function photo() {
  const target = {
    isConnected: true,
    files: [new File(['image'], '云.webp', { type: 'image/webp' })],
    closest: () => null,
  }
  return { stopPropagation() {}, target, currentTarget: target }
}
const media = { url: '/uploads/cloud.webp', mime_type: 'image/webp', saved_percent: 45 }

test('微动态空表单先选图即保留挂载，失败释放忙碌且保持干净，重试成功回填', async (t) => {
  const pending = [Promise.withResolvers(), Promise.withResolvers()]
  let i = 0
  mockGlobals(t, {
    document: new EventTarget(),
    fetch: async (path) => path === '/api/notes' ? Response.json([]) : pending[i++].promise,
  })
  let dirty = false
  let uploading = false
  const props = {
    token: 'fixture',
    setDirty(value) { dirty = value },
    setUploading(value) { uploading = value },
  }
  const form = mount(() => NoteDesk(props))
  const file = () => form.find((n) => n.props.type === 'file')
  file().onChange(photo())
  assert.equal(uploading, true)
  assert.equal(file().disabled, true)
  pending[0].resolve(Response.json({ detail: '图片上传失败' }, { status: 503 }))
  await form.flush()
  assert.equal(uploading || dirty, false)
  assert.equal(file().disabled, false)
  assert.ok(form.find((n) => n.props.role === 'alert'))
  file().onChange(photo())
  assert.equal(uploading, true)
  pending[1].resolve(Response.json(media, { status: 201 }))
  await form.flush()
  assert.equal(form.find((n) => n.props.name === 'image').value, media.url)
  assert.equal(uploading, false)
  assert.equal(dirty, true)
})

test('退出后旧配图上传才返回，不释放新会话的上传锁', async (t) => {
  const pending = Promise.withResolvers()
  mockGlobals(t, {
    document: new EventTarget(),
    fetch: async (path) => path === '/api/notes' ? Response.json([]) : pending.promise,
  })
  const states = []
  const form = mount(() => NoteDesk({
    token: 'old',
    setDirty: () => assert.fail('已退出的表单不应回填配图'),
    setUploading: (value) => states.push(value),
  }))
  const file = photo()
  form.find((n) => n.props.type === 'file').onChange(file)
  unmount()
  file.currentTarget.isConnected = false
  pending.resolve(Response.json(media, { status: 201 }))
  await new Promise(setImmediate)
  assert.deepEqual(states, [true])
})

function settings() {
  let dirty = false
  const model = {
    draft: { ...blankArticle, title: '云隙', content_md: '原文' },
    tags: '茶',
    setMessage() {},
    begin: () => true,
    end() {},
  }
  const props = {
    model,
    token: 'fixture',
    step: 'settings',
    complete(updated) { props.step = updated ? 'updated' : 'saved' },
    close: unmount,
    setDialogDirty(value) { dirty = value },
  }
  const dialog = mount(() => PublishDialog(props))
  const field = (name) => dialog.find((node) => node.props.name === name)
  const change = (name, value) => {
    field(name).onChange(name === 'tags' ? { values: [value], input: '' } : { target: { value } })
    dialog.draw()
  }
  return { dialog, model, field, change, props, dirty: () => dirty }
}

test('M6 重登期间旧封面上传回包不能改写新封面或解除新上传的锁', async (t) => {
  const uploads = [Promise.withResolvers(), Promise.withResolvers()]
  let i = 0, ended = 0
  mockGlobals(t, {
    document: new EventTarget(),
    fetch: async (_, init) => init.method === 'POST' ? uploads[i++].promise : Response.json([]),
  })
  const { dialog, model, field, props } = settings()
  model.end = () => ended++
  const upload = () => dialog.find((n) => n.props['aria-label'] === '上传封面').onChange(photo())
  upload()
  props.token = 'renewed'
  dialog.draw()
  assert.equal(ended, 1)
  upload()
  uploads[0].resolve(Response.json({ ...media, url: '/uploads/old.webp' }, { status: 201 }))
  await dialog.flush()
  assert.equal(ended, 1)
  assert.notEqual(field('cover').value, '/uploads/old.webp')
  uploads[1].resolve(Response.json(media, { status: 201 }))
  await dialog.flush()
  assert.equal(ended, 2)
  assert.equal(field('cover').value, media.url)
  unmount()
})

test('M6 过期发布请求即便成功也不能替新会话打开发布回执', async (t) => {
  const pending = Promise.withResolvers()
  mockGlobals(t, { document: new EventTarget(), fetch: async () => Response.json([]) })
  const { dialog, props, model, change } = settings()
  change('summary', '等待确认')
  let sent = 0
  model.save = () => { sent++; return pending.promise }
  dialog.button('确认发布').onClick()
  assert.equal(sent, 1)
  document.dispatchEvent(new CustomEvent('kumoma:auth-expired', { detail: { token: props.token } }))
  pending.resolve(true)
  await dialog.flush()
  assert.equal(props.step, 'settings')
  unmount()
})

test('M6 新会话处理留言时，前一会话的回包不能解锁、刷新或发通知', async (t) => {
  const jobs = [Promise.withResolvers(), Promise.withResolvers()]
  let sent = 0, reads = 0, toasts = 0
  mockGlobals(t, {
    document: new EventTarget(),
    fetch: async (path, init) => {
      if (init.method === 'PATCH') return jobs[sent++].promise
      if (path !== '/api/guestbook') return Response.json([])
      reads++
      return Response.json([{ id: 1, nickname: '茶', mood: '晴', content: '云', created_at: '2026-12-01' }])
    },
  })
  document.addEventListener('kumoma:toast', () => toasts++)
  const props = { token: 'first', mode: 'discussion' }
  const view = mount(() => Moderation(props))
  await view.flush()
  view.button('置顶').onClick()
  props.token = 'renewed'
  await view.flush()
  view.button('置顶').onClick()
  assert.equal(sent, 2)
  jobs[0].resolve(Response.json({}))
  await view.flush()
  assert.equal(view.button('置顶').disabled, true)
  assert.deepEqual([reads, toasts], [1, 0])
  jobs[1].resolve(Response.json({}))
  await view.flush()
  assert.equal(view.button('置顶').disabled, false)
  assert.deepEqual([reads, toasts], [2, 1])
  unmount()
})

test('发布弹窗按预填后基线保护摘要与标签，恢复原值或取消即解除且正文不变', () => {
  const { dialog, model, field, dirty, change } = settings()
  assert.ok(field('slug').value)
  assert.equal(dirty(), false)
  change('summary', '更新摘要')
  assert.equal(dirty(), true)
  change('summary', '')
  assert.equal(dirty(), false)
  change('tags', '新标签')
  assert.equal(dirty(), true)
  dialog.button('取消').onClick()
  assert.equal(dirty(), false)
  assert.equal(model.draft.content_md, '原文')
  assert.equal(model.draft.summary, '')
  assert.equal(model.draft.slug, '')
  assert.equal(model.tags, '茶')
})

test('封面上传成功就地报告节省量，不触发浮动通知，成功提交解除离开保护', async (t) => {
  mockGlobals(t, { document: new EventTarget(), fetch: async () => Response.json(media, { status: 201 }) })
  const notices = []
  document.addEventListener('kumoma:toast', (event) => notices.push(event.detail))
  const { dialog, model, field, dirty } = settings()
  dialog.find((n) => n.props['aria-label'] === '上传封面').onChange(photo())
  await dialog.flush()
  assert.equal(field('cover').value, media.url)
  assert.match(text(dialog.find((n) => n.props.role === 'status').children), /封面已上传.*45%/)
  assert.deepEqual(notices, [])
  assert.equal(dirty(), true)
  model.save = async () => true
  dialog.button('确认发布').onClick()
  await dialog.flush()
  assert.ok(dialog.find((n) => n.props.post === model.draft && n.props.updated === false))
  assert.equal(dirty(), false)
})
