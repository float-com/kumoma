import test from 'node:test'
import assert from 'node:assert/strict'
import { mount, mockGlobals, text, walk } from './helpers/components.mjs'
import { unmount } from './helpers/draft-hooks.mjs'

const { confirmSwitch, unsavedChanges } = await import('../src/components/studio/studioTabs.ts')
const { uploadManaged, localVideoLimit } = await import('../src/components/studio/mediaUpload.ts')
const { useSiteSettings } = await import('../src/components/studio/useSiteSettings.ts')
const { default: Moderation } = await import('../src/components/studio/Moderation.tsx')
const { default: CatalogDesk } = await import('../src/components/studio/CatalogDesk.tsx')

const token = 'fixture'
const MiB = 1024 * 1024
const pdf = new File(['%PDF-1.7'], '测试 简历.pdf', { type: 'application/pdf' })
const video = new File(['1234ftypdemo'], 'demo.mp4', { type: 'video/mp4' })

function setting(t, section, initial, fetch) {
  const flags = { dirty: false, saving: false, uploading: false }
  mockGlobals(t, { fetch })
  const props = {
    section,
    token,
    setDirty: (value) => (flags.dirty = value),
    setUploading: (value) => (flags.uploading = value),
    setSaving: (value) => (flags.saving = value),
  }
  const view = mount(() => useSiteSettings(props, () => initial))
  t.after(unmount)
  return { view, flags }
}

test('写作台主标签、子标签、退出与页面离开共用表单和上传守卫', (t) => {
  const warnings = []
  mockGlobals(t, {
    confirm: (message) => {
      warnings.push(message)
      return false
    },
  })
  const clean = {
    article: false,
    note: false,
    now: false,
    works: false,
    assets: false,
    resume: false,
    uploading: false,
    saving: false,
  }
  assert.equal(unsavedChanges(clean), false)
  assert.equal(confirmSwitch(clean), true)
  for (const key of Object.keys(clean)) {
    const changed = { ...clean, [key]: true }
    assert.equal(unsavedChanges(changed), true)
    assert.equal(confirmSwitch(changed), false)
  }
  assert.equal(warnings.length, 7)
  assert.match(warnings.join('\n'), /作品集.*\n素材库.*\n简历.*\n文件仍在上传/)
  globalThis.confirm = () => true
  assert.equal(confirmSwitch({ ...clean, works: true }), true)
  assert.equal(confirmSwitch({ ...clean, resume: true, uploading: true }), true)
  assert.equal(confirmSwitch({ ...clean, saving: true }), false)
})

test('作品编辑保留推荐位，识别保留字与重复标识，取消编辑不丢失之前的列表更改', (t) => {
  const work = { name: '测试', cover: '/cover.webp', kind: 'ai', screenshots: [], highlights: [] }
  let value = {
    items: [
      { ...work, slug: 'demo' },
      { ...work, slug: 'second' },
    ],
    featured_slug: 'demo',
    secondary_slug: 'second',
    hidden_static_slugs: [],
  }
  let editor = null
  mockGlobals(t, { confirm: () => true })
  const view = mount(() => {
    const list = CatalogDesk({ value, editor, edit: (next) => (value = next), open: (next) => (editor = next) })
    const panel = walk(list).find((node) => node.type?.name === 'WorkEditor')
    return panel ? [list, panel.type(panel.props)] : list
  })
  t.after(unmount)
  view.button('隐藏示例').onClick()
  assert.equal(value.hidden_static_slugs.length, 1)
  const previous = value
  view.button('编辑').onClick()
  const slug = () => view.find((node) => node.props.name === 'slug')
  slug().onChange('')
  slug().onChange('second')
  assert.match(slug().issue, /其他条目/)
  slug().onChange('view')
  assert.match(slug().issue, /保留/)
  slug().onChange('renamed')
  assert.equal(slug().issue, '')
  assert.equal(value.featured_slug, 'renamed')
  assert.equal(value.secondary_slug, 'second')
  view.button('取消本次编辑').onClick()
  assert.equal(value, previous)
  view.button('恢复示例').onClick()
  assert.deepEqual(value.hidden_static_slugs, [])
})

test('作品集首存显式传 null，409 后保留草稿与旧版本，只有确认重读才清空', async (t) => {
  const reads = [{ configured: false }, { configured: true, updated_at: 'v2', items: [] }]
  const writes = []
  const { view, flags } = setting(t, 'works', { items: [] }, async (path, init) => {
    if (init.method === 'GET') {
      assert.equal(path, '/api/works')
      assert.equal(init.headers.has('Authorization'), false)
      return Response.json(reads.shift())
    }
    assert.equal(path, '/api/studio/works')
    assert.equal(init.headers.get('Authorization'), 'Bearer fixture')
    writes.push(JSON.parse(init.body))
    return Response.json({ detail: '版本已变化' }, { status: 409 })
  })
  const initial = await view.flush()
  assert.deepEqual(initial.value, { items: [] })
  const draft = { items: [{ slug: 'test-one' }] }
  initial.edit(draft)
  assert.equal(flags.dirty, true)
  const saving = view.draw().save()
  assert.equal(flags.saving, true)
  assert.equal(await saving, false)
  assert.deepEqual(flags, { dirty: true, saving: false, uploading: false })
  assert.equal(view.draw().conflict, true)
  assert.equal(view.draw().value, draft)
  assert.equal(await view.draw().save(), false)
  assert.deepEqual(writes, [{ ...draft, expected_updated_at: null }])
  mockGlobals(t, { confirm: () => false })
  await view.draw().load()
  assert.equal(view.draw().value, draft)
  globalThis.confirm = () => true
  await view.draw().load()
  assert.equal(view.draw().version, 'v2')
  assert.equal(view.draw().conflict, false)
  assert.equal(flags.dirty, false)
})

test('失效文件冲突保持可编辑，修复后重试携带原版本，级联统计不混入下次保存', async (t) => {
  const writes = []
  const initial = { items: [] }
  const { view, flags } = setting(t, 'works', initial, async (_, init) => {
    if (init.method === 'GET') return Response.json({ configured: true, updated_at: 'v1', ...initial })
    const body = JSON.parse(init.body)
    writes.push(body)
    if (writes.length === 1)
      return Response.json({ detail: { code: 'MEDIA_UNAVAILABLE', message: '文件失效，请重新上传' } }, { status: 409 })
    return Response.json({
      items: body.items, configured: true, updated_at: 'v2', synced: { resume: 1, posts: 3 },
    })
  })
  await view.flush()
  const draft = { items: [{ slug: 'new', name: '本机输入', cover: '/uploads/broken' }] }
  view.draw().edit(draft)
  assert.equal(await view.draw().save(), false)
  assert.equal(view.draw().value, draft)
  assert.equal(view.draw().conflict, false)
  assert.match(view.draw().error, /请重新上传/)
  assert.equal(flags.dirty, true)
  const fixed = { items: [{ ...draft.items[0], cover: '/images/ok.webp' }] }
  view.draw().edit(fixed)
  assert.equal(await view.draw().save(), true)
  assert.equal(flags.dirty, false)
  assert.match(view.draw().message, /1 条简历经历、3 篇关联文章/)
  assert.deepEqual(view.draw().value, fixed)
  await view.draw().save()
  assert.deepEqual(writes.map((w) => w.expected_updated_at), ['v1', 'v1', 'v2'])
  assert.equal('synced' in writes[2], false)
})

test('在线简历保存和还原示例均沿用最新乐观锁，复位也保留版本', async (t) => {
  const writes = []
  const initial = { name: '示例', sample: false }
  const { view, flags } = setting(t, 'resume', initial, async (path, init) => {
    if (init.method === 'GET')
      return Response.json({ ...initial, name: '线上', configured: true, updated_at: 'v1' })
    assert.equal(path, '/api/studio/resume')
    writes.push(JSON.parse(init.body))
    return Response.json(
      writes.length === 1
        ? { ...initial, name: '新名', configured: true, updated_at: 'v2' }
        : { configured: false, updated_at: 'v3' },
    )
  })
  mockGlobals(t, { confirm: () => true })
  const first = await view.flush()
  first.edit({ ...first.value, name: '新名' })
  assert.equal(await view.draw().save(), true)
  assert.equal(flags.dirty, false)
  assert.equal(view.draw().value.name, '新名')
  assert.equal(await view.draw().save(true), true)
  assert.deepEqual(writes, [
    { ...initial, name: '新名', expected_updated_at: 'v1' },
    { reset: true, expected_updated_at: 'v2' },
  ])
  assert.equal(view.draw().version, 'v3')
  assert.equal(view.draw().configured, false)
  assert.equal(view.draw().value, initial)
})

test('素材库多图顺序上传，失败保留已完成的文件，后续可继续编辑', async (t) => {
  const image = new File(['img'], 'fixture.png', { type: 'image/png' })
  const calls = []
  const { view, flags } = setting(t, 'assets', { items: [] }, async (path, init) => {
    if (init.method === 'GET') return Response.json({ configured: false })
    assert.equal(path, '/api/studio/upload')
    calls.push(init.body.get('file').name)
    return calls.length === 1
      ? Response.json({ url: '/uploads/1.webp' })
      : Response.json({ detail: '图片无效' }, { status: 415 })
  })
  const form = await view.flush()
  form.transfer.start('shots', [image, image, image], 'image', (items) => form.edit({ items }))
  assert.equal(flags.uploading, true)
  const after = await view.flush()
  assert.deepEqual(calls, ['fixture.png', 'fixture.png'])
  assert.equal(after.error, '图片无效')
  assert.deepEqual(after.value, { items: [{ url: '/uploads/1.webp' }] })
  assert.equal(flags.uploading, false)
  assert.equal(flags.dirty, true)
})

test('切页时终止在途 PDF 上传，延迟到达的结果不能覆盖新表单', async (t) => {
  let signal, finish
  const { view, flags } = setting(t, 'resume', { pdf_url: '' }, async (path, init) => {
    if (init.method === 'GET') return Response.json({ configured: false })
    assert.match(String(path), /\/api\/studio\/upload\/file\?kind=pdf/)
    signal = init.signal
    return new Promise((resolve) => (finish = resolve))
  })
  const form = await view.flush()
  let received = false
  form.transfer.start('pdf_url', [pdf], 'pdf', () => (received = true))
  assert.equal(flags.uploading, true)
  assert.equal(signal.aborted, false)
  unmount()
  assert.equal(signal.aborted, true)
  finish(Response.json({ url: '/uploads/test.pdf' }))
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(received, false)
})

const send = (kind, file, progress = () => {}) =>
  uploadManaged(kind, file, token, new AbortController().signal, progress)

test('本地视频、PDF 与音频通过原始二进制上传并规范 MIME，保留文件名', async (t) => {
  const files = []
  mockGlobals(t, {
    fetch: async (path, init) => {
      assert.equal(init.headers.get('Authorization'), 'Bearer fixture')
      if (path === '/api/studio/media/presign') return Response.json({ mode: 'local', max_bytes: 10 * MiB })
      const url = new URL(path, 'https://example.invalid')
      assert.equal(url.pathname, '/api/studio/upload/file')
      assert.ok(init.body instanceof Blob)
      files.push([
        url.searchParams.get('kind'),
        url.searchParams.get('filename'),
        init.headers.get('Content-Type'),
        init.body.size,
      ])
      return Response.json({ url: '/uploads/file' })
    },
  })
  await send('video', video)
  await send('pdf', pdf)
  await send('audio', new File(['RIFF....WAVE'], 'sound.WAV', { type: 'audio/x-wav' }))
  assert.deepEqual(files, [
    ['video', video.name, video.type, video.size],
    ['pdf', pdf.name, pdf.type, pdf.size],
    ['audio', 'sound.WAV', 'audio/wav', 12],
  ])
  await assert.rejects(
    send('video', new File([video, new Uint8Array(10 * MiB)], video.name, { type: video.type })),
    { message: localVideoLimit },
  )
  assert.equal(files.length, 3)
})

test('COS 视频先签发再 PUT，进度取自浏览器，直传不携带密钥，成功后仅提交签发的 key', async (t) => {
  const upload_url = 'https://bucket.invalid/demo.mp4?signature=fixture'
  const calls = []
  const progress = []
  const key = 'prefix/demo.mp4'
  const filename = video.name
  const content_type = video.type
  class Request {
    upload = {}
    headers = {}
    open(method, url) {
      calls.push([method, url])
    }
    setRequestHeader(key, value) {
      this.headers[key] = value
    }
    send(body) {
      assert.equal(body, video)
      assert.deepEqual(this.headers, { 'Content-Type': content_type, 'x-cos-forbid-overwrite': 'true' })
      this.upload.onprogress({ lengthComputable: true, loaded: 3, total: 12 })
      this.status = 200
      this.onload()
      this.onloadend()
    }
  }
  mockGlobals(t, {
    location: { origin: 'https://site.invalid' },
    XMLHttpRequest: Request,
    fetch: async (path, init) => {
      assert.equal(init.headers.get('Authorization'), 'Bearer fixture')
      calls.push([path, JSON.parse(init.body)])
      return Response.json(
        path.endsWith('/presign')
          ? { mode: 'cos', key, upload_url, content_type,
              headers: { 'Content-Type': content_type, 'x-cos-forbid-overwrite': 'true' } }
          : { url: '/uploads/demo.mp4' },
      )
    },
  })
  const result = await send('video', video, (percent) => progress.push(percent))
  assert.equal(result.url, '/uploads/demo.mp4')
  assert.deepEqual(progress, [25, 100])
  assert.deepEqual(calls, [
    ['/api/studio/media/presign', { filename, content_type, size_bytes: video.size }],
    ['PUT', upload_url],
    ['/api/studio/media/complete', { key, filename, content_type }],
  ])
})

function videoFlow(t, responses) {
  const calls = []
  const delays = []
  const content_type = 'video/mp4'
  const signed = {
    mode: 'cos', key: 'blog/video/202701/demo.mp4', content_type,
    headers: { 'Content-Type': content_type, 'x-cos-forbid-overwrite': 'true' },
    upload_url: 'https://bucket.invalid/demo.mp4?signature=not-for-storage',
    expires_in: 300, confirm_expires_in: 420,
  }
  const timer = setTimeout
  mockGlobals(t, {
    location: { origin: 'https://site.invalid' },
    setTimeout(fn, delay) {
      if (delay >= 1000 && delay < 8000) {
        delays.push(delay)
        return timer(fn, 0)
      }
      return timer(fn, delay)
    },
    XMLHttpRequest: class {
      upload = {}
      open(method) { calls.push(method) }
      setRequestHeader() {}
      send() { this.status = 200; this.onload(); this.onloadend() }
    },
    fetch: async (url, init) => {
      calls.push(url.split('/').at(-1))
      if (url.endsWith('/presign')) return Response.json(signed)
      assert.deepEqual(JSON.parse(init.body), { key: signed.key, filename: 'demo.mp4', content_type })
      return responses.shift()(init)
    },
  })
  return { calls, delays }
}

const busy = (status, seconds) => () => Response.json({ detail: '忙' }, {
  status, headers: seconds ? { 'Retry-After': String(seconds) } : {},
})
const confirmed = () => Response.json({ url: '/uploads/demo.mp4' })

test('COS 只重试确认，按 Retry-After 退避，不重复签发和 PUT', async (t) => {
  const { calls, delays } = videoFlow(t, [busy(503, 3), busy(502, 1), confirmed])
  const result = await send('video', video)
  assert.equal(result.url, '/uploads/demo.mp4')
  assert.deepEqual(calls, ['presign', 'PUT', 'complete', 'complete', 'complete'])
  assert.deepEqual(delays, [3000, 2000])
})

test('COS 两次退避耗尽后仅保留确认参数，续登后手动补登可回填', async (t) => {
  const { confirmVideo } = await import('../src/components/studio/mediaUpload.ts')
  const { calls } = videoFlow(t, [busy(502, 1), busy(503, 1), busy(502, 1), (init) => {
    assert.equal(init.headers.get('Authorization'), 'Bearer renewed')
    return confirmed()
  }])
  const signal = new AbortController().signal
  let ticket
  const keep = (next) => { ticket = next }
  const started = Date.now()
  await assert.rejects(uploadManaged('video', video, token, signal, () => {}, keep), { status: 502 })
  assert.deepEqual(Object.keys(ticket).sort(), ['content_type', 'expiresAt', 'filename', 'key'])
  assert.ok(ticket.expiresAt >= started + 420000 && ticket.expiresAt <= Date.now() + 420000)
  assert.equal((await confirmVideo(ticket, 'renewed', signal, keep)).url, '/uploads/demo.mp4')
  assert.equal(ticket, undefined)
  assert.deepEqual(calls, ['presign', 'PUT', 'complete', 'complete', 'complete', 'complete'])
})

test('COS 不重试已撤销的 503、格式错误或过期票据', async (t) => {
  const { confirmVideo } = await import('../src/components/studio/mediaUpload.ts')
  const { calls } = videoFlow(t, [busy(503), busy(415), busy(400)])
  let ticket
  const keep = (next) => { ticket = next }
  const signal = new AbortController().signal
  for (const status of [503, 415, 400]) {
    await assert.rejects(uploadManaged('video', video, token, signal, () => {}, keep), { status })
    assert.equal(ticket, undefined)
  }
  await assert.rejects(confirmVideo({ key: 'expired', expiresAt: 0 }, token, signal, keep), /过期/)
  assert.equal(calls.filter((s) => s === 'complete').length, 3)
})

test('当前作品补确认时使用最新表单和续登令牌，双击不能重复登记', async (t) => {
  let renewed = false
  let finish = Promise.withResolvers()
  const props = { section: 'works', token, setDirty() {}, setSaving() {},
    setUploading(active) { if (!active) finish.resolve() } }
  const source = { configured: true, updated_at: 'v1', items: [
    { id: 'w_0000000000000001', name: '测试', slug: 'game', video_url: '', tags: [], highlights: [], screenshots: [] },
  ], featured_slug: '', secondary_slug: '', hidden_static_slugs: [] }
  const { calls } = videoFlow(t, [busy(502, 1), busy(502, 1), busy(502, 1), (init) => {
    renewed = init.headers.get('Authorization') === 'Bearer renewed'
    return confirmed()
  }])
  const upload = globalThis.fetch
  globalThis.fetch = (path, init) => path === '/api/works' ? Response.json(source) : upload(path, init)
  const view = mount(() => {
    const state = useSiteSettings(props, () => source)
    if (!state.value) return null
    const tree = CatalogDesk({ ...state, editor: 0 })
    const editor = walk(tree).find((node) => node.type?.name === 'WorkEditor')
    const fields = editor.type(editor.props)
    const videoField = walk(fields).find((node) => node.props.kind === 'video')
    return [fields, videoField.type(videoField.props)]
  })
  t.after(unmount)
  await view.flush()
  const input = view.find((n) => n.props.name === 'video_url_upload')
  input.onChange({ currentTarget: { files: [video], value: 'video' } })
  await finish.promise
  assert.ok(view.button('重试确认'))
  props.token = 'renewed'
  view.find((n) => n.props.name === 'name').onChange('补充标题')
  const retry = view.button('重试确认')
  finish = Promise.withResolvers()
  retry.onClick()
  retry.onClick()
  await finish.promise
  await view.flush()
  assert.equal(renewed, true)
  assert.equal(view.button('重试确认'), undefined)
  assert.equal(view.find((n) => n.props.name === 'name').value, '补充标题')
  assert.equal(view.find((n) => n.props.name === 'video_url').value, '/uploads/demo.mp4')
  assert.deepEqual(calls, ['presign', 'PUT', 'complete', 'complete', 'complete', 'complete'])
})

test('COS 退避中取消立即停止，不重复上传或确认', async (t) => {
  const { calls } = videoFlow(t, [busy(502, 1), confirmed])
  const controller = new AbortController()
  const timer = setTimeout
  globalThis.setTimeout = (fn, ms) => {
    if (ms === 1000) queueMicrotask(() => controller.abort())
    return timer(fn, ms)
  }
  await assert.rejects(uploadManaged('video', video, token, controller.signal, () => {}), { name: 'AbortError' })
  assert.deepEqual(calls, ['presign', 'PUT', 'complete'])
})

test('素材原图与预览图分流，下载图保留原始字节，拒绝伪装成图片的 SVG 扩展名', async (t) => {
  const image = new File(['fixture image'], '素材.JPEG', { type: 'image/jpeg' })
  const calls = []
  mockGlobals(t, {
    fetch: async (path, init) => {
      calls.push([path, init])
      return Response.json({ url: '/uploads/a.jpeg' })
    },
  })
  await send('original', image)
  await send('image', image)
  await assert.rejects(send('original', new File([image], 'bad.svg', { type: image.type })), { status: 415 })
  await assert.rejects(send('original', new File([image], 'bad.png', { type: image.type })), { status: 415 })
  assert.equal(calls.length, 2)
  const [raw, preview] = calls
  assert.equal(
    raw[0],
    '/api/studio/upload/file?' + new URLSearchParams({ kind: 'image', filename: image.name }),
  )
  assert.equal(raw[1].headers.get('Content-Type'), image.type)
  assert.equal(raw[1].body, image)
  assert.equal(preview[0], '/api/studio/upload')
  assert.equal(preview[1].body.get('file').name, image.name)
})

test('伪造视频、扩展名不匹配、SVG 与超限文件在请求前拦截', async (t) => {
  const calls = []
  mockGlobals(t, {
    fetch: async (path) => {
      calls.push(path)
      return Response.json({})
    },
  })
  await assert.rejects(send('video', new File(['text'], video.name, { type: video.type })), { status: 415 })
  await assert.rejects(send('pdf', new File([pdf], pdf.name, { type: 'audio/mpeg' })), { status: 415 })
  await assert.rejects(send('image', new File(['svg'], 'bad.SVG', { type: 'image/png' })), { status: 415 })
  await assert.rejects(send('audio', { name: 'big.mp3', type: 'audio/mpeg', size: 10 * MiB + 1 }), {
    status: 413,
  })
  await assert.rejects(send('video', { name: 'big.webm', type: 'video/webm', size: 30 * MiB + 1 }), {
    status: 413,
  })
  assert.deepEqual(calls, [])
})

test('图床按原名或地址查找，待清理文件禁用复制且允许按原身份重试', async (t) => {
  const media = { id: 4, filename: '云图.png', url: '/uploads/test.webp', mime_type: 'image/webp',
    size_bytes: 1024, created_at: '2026-01-01', deleting: true }
  const requests = []
  mockGlobals(t, {
    confirm: () => true,
    document: new EventTarget(),
    fetch: async (path, init) => {
      if (init.method !== 'GET') {
        requests.push(path)
        return new Response(null, { status: 204 })
      }
      return Response.json(requests.length ? [] : [media])
    },
  })
  const view = mount(() => Moderation({ token, mode: 'media' }))
  t.after(unmount)
  await view.flush()
  assert.equal(view.find((n) => n.props.type === 'search').placeholder, '按文件名或地址搜索')
  assert.equal(view.button('复制 Markdown').disabled, true)
  assert.equal(walk(view.draw()).filter((n) => n.type === 'img').length, 0)
  view.button('待重试清理').onClick()
  await view.flush()
  assert.deepEqual(requests, ['/api/studio/media/4?expected_url=%2Fuploads%2Ftest.webp'])
  assert.equal(view.button('待重试清理'), undefined)
})

test('图床分页附件使用文件标签，409 同步列出三类站点配置，取消时不会强制删除', async (t) => {
  const calls = []
  const item = {
    id: 9,
    url: '/uploads/resume.pdf',
    filename: pdf.name,
    mime_type: pdf.type,
    size_bytes: pdf.size,
    created_at: '2026-12-10T10:12:00Z',
  }
  mockGlobals(t, {
    confirm: () => true,
    fetch: async (path, init) => {
      calls.push(path)
      if (init.method === 'GET') return Response.json([item], { headers: { 'X-Total-Count': '1' } })
      return Response.json(
        { detail: { code: 'MEDIA_IN_USE', posts: [], notes: [], settings: ['简历', '作品集', '素材库'] } },
        { status: 409 },
      )
    },
  })
  const view = mount(() => Moderation({ token, mode: 'media' }))
  t.after(unmount)
  await view.flush()
  assert.equal(
    view.find((n) => n.type === 'img'),
    undefined,
  )
  assert.match(text(view.draw()), /PDF/)
  view.button('删除').onClick()
  assert.match(text(await view.flush()), /简历、作品集、素材库/)
  view.button('取消').onClick()
  assert.equal(view.button('确认强制删除'), undefined)
  assert.deepEqual(calls, [
    '/api/studio/media?limit=24&offset=0',
    '/api/studio/media/9?expected_url=%2Fuploads%2Fresume.pdf',
  ])
})
