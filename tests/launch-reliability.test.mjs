import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { mockGlobals, mount, text, walk } from './helpers/components.mjs'
import { unmount } from './helpers/draft-hooks.mjs'

const { default: Bookshelf } = await import('../src/components/blog/Bookshelf.tsx')
const { default: Dashboard } = await import('../src/components/studio/Dashboard.tsx')
const { default: NowPlaying } = await import('../src/components/bento/NowPlaying.tsx')
const { Rows, RowTools, Field } = await import('../src/components/studio/SettingsFields.tsx')
const { useSiteSettings } = await import('../src/components/studio/useSiteSettings.ts')
const { useSessionGuard } = await import('../src/components/studio/useFormRevision.ts')

const source = (file) => readFileSync(new URL('../src/' + file, import.meta.url), 'utf8')

test('M5 静态和在线阅读共用 main 外的顶层进度槽，细线不拦截顶栏点击', () => {
  const base = source('layouts/BaseLayout.astro')
  assert.match(base, /<TopBar \/>\s*<slot name="reading-progress" \/>[\s\S]*?<main\s/)
  for (const file of ['layouts/BlogLayout.astro', 'pages/blog/read.astro'])
    assert.match(source(file), /<ReadingProgress slot="reading-progress" \/>/)
  const line = source('styles/blog.css').match(/#reading\s*{([^}]*)}/)[1]
  assert.match(line, /pointer-events: none/)
  assert.match(line, /z-index: 12/)
  assert.match(source('styles/global.css'), /main\.wrap\s*{[^}]*z-index: 1;/)
})

test('M5 写作台基础宽度低特异性，保留桌面、窄屏和快切文章三档', () => {
  assert.doesNotMatch(source('styles/blog.css'), /\.studio :is\(input:not\([^}]+width:\s*100%/)
  assert.match(source('styles/studio.css'), /:where\(\.studio\) :is\(input:not\([^}]+width:\s*100%/)
  const css = source('styles/studio-editor.css')
  assert.match(css, /\.studio \.library-tools select\s*{\s*width: min\(185px, 100%\)/)
  assert.match(css, /\.studio \.mini-library \.library-tools select\s*{\s*width: 100%/)
  assert.match(css, /@media \(max-width: 700px\)[\s\S]*\.studio \.library-tools select\s*{\s*width: 100%/)
})

test('M6 首次读取专栏失败仅在换令牌后补读一次，后续重登保留未保存版本', async (t) => {
  t.after(unmount)
  const tokens = []
  mockGlobals(t, {
    document: new EventTarget(),
    fetch: async (path, init) => {
      assert.equal(path, '/api/studio/columns')
      tokens.push(init.headers.get('Authorization'))
      if (tokens.length === 1) return Response.json({ detail: '已过期' }, { status: 401 })
      return Response.json({ items: [], configured: true, updated_at: 'v1' })
    },
    confirm: () => assert.fail('自动恢复不能要求丢弃本地草稿'),
  })
  const props = { token: 'initial', section: 'columns', setDirty() {}, setUploading() {}, setSaving() {} }
  const view = mount(() => useSiteSettings(props, () => ({ items: [] })))
  assert.ok((await view.flush()).error)
  await view.flush()
  assert.equal(tokens.length, 1)
  props.token = 'new'
  view.draw()
  assert.equal((await view.flush()).version, 'v1')
  view.draw().edit({ items: [{ name: '正在编辑' }] })
  props.token = 'again'
  view.draw()
  const last = await view.flush()
  assert.equal(last.value.items[0].name, '正在编辑')
  assert.equal(last.dirty, true)
  assert.deepEqual(tokens, ['Bearer initial', 'Bearer new'])
})

test('M6 旧会话过期、重登、卸载均能隔离迟到回包，另一会话的事件无影响', (t) => {
  mockGlobals(t, { document: new EventTarget() })
  let token = 'a', resets = 0
  const guard = mount(() => useSessionGuard(token, () => resets++))
  const first = guard.draw()()
  const expire = (token) => document.dispatchEvent(new CustomEvent('kumoma:auth-expired', { detail: { token } }))
  expire('b')
  assert.ok(first())
  expire('a')
  assert.equal(first(), false)
  token = 'b'
  const second = guard.draw()()
  assert.equal(resets, 1)
  expire('a')
  assert.ok(second())
  unmount()
  assert.equal(second(), false)
})

test('M6 近况广播的构造、发信、关闭失败都不能覆盖已提交状态或破坏首页', async (t) => {
  const doc = new EventTarget()
  let mode, closed = 0
  mockGlobals(t, {
    document: doc, window: { setInterval: () => 0 },
    fetch: async (_, init) => Response.json({ focus: init.method === 'PUT' ? '已更新' : '原始' }),
    FormData: class { get() { return '1' } },
    BroadcastChannel: class {
      constructor() { if (mode === 'open') throw Error('denied') }
      postMessage() { if (mode === 'send') throw Error('denied') }
      close() { closed++; if (mode === 'close') throw Error('denied') }
    },
  })
  for (mode of ['open', 'send', 'close']) {
    const editor = walk(Dashboard({ token: 'test', setDirty() {} })).find((n) => n.type?.name === 'NowEditor')
    const view = mount(() => editor.type(editor.props))
    await view.flush()
    await view.find((n) => n.type === 'form').onSubmit({ preventDefault() {} })
    assert.equal(view.find((n) => n.props.name === 'focus').defaultValue, '已更新')
    assert.equal(view.find((n) => n.props.role === 'alert'), undefined)
    unmount()
    const home = mount(() => NowPlaying())
    assert.match(text(await home.flush()), /原始/)
    unmount()
  }
  assert.equal(closed, 4)
})

test('M6 备份回包在换账号或卸载后不得触发下载、弹窗或存储写入', async (t) => {
  const doc = new EventTarget()
  const events = []
  doc.addEventListener('kumoma:toast', () => events.push('toast'))
  doc.createElement = () => events.push('download')
  let pending
  mockGlobals(t, {
    document: doc, fetch: () => pending.promise,
    localStorage: { getItem: () => '', setItem: () => events.push('storage') },
  })
  for (const action of ['renew', 'leave']) {
    let token = 'a'
    const backup = walk(Dashboard({ token, setDirty() {} })).find((n) => n.type?.name === 'Backup')
    const view = mount(() => backup.type({ token }))
    pending = Promise.withResolvers()
    const done = view.find((n) => n.type === 'button').onClick()
    if (action === 'renew') { token = 'b'; view.draw() }
    else unmount()
    pending.resolve(new Response('fixture', { headers: { 'content-type': 'application/zip' } }))
    await done
    assert.deepEqual(events, [])
    unmount()
  }
})

test('M6 行键跟随重排和删除，单行编辑不丢焦点或将客户端键写入 JSON', () => {
  let items = [{ name: '甲' }, { name: '乙' }]
  const draw = () => Rows({ title: '技能', items, change: (next) => { items = next }, limit: 6, empty: { name: '' },
    children: (_row, _index, update) => ({ type: 'mock', props: { update } }) })
  const keys = () => walk(draw()).filter((n) => n.props.className === 'desk-record').map((n) => n.key)
  const tools = () => walk(draw()).find((n) => n.type === RowTools).props
  const ids = keys()
  walk(draw()).find((n) => n.type === 'mock').props.update({ name: '甲改' })
  assert.deepEqual(keys(), ids)
  tools().move(1)
  assert.deepEqual(keys(), [...ids].reverse())
  tools().remove()
  assert.deepEqual(keys(), [ids[0]])
  assert.equal(JSON.stringify(items), '[{"name":"甲改"}]')
  const field = mount(() => Field({ name: 'title', label: '标题', onChange() {} }))
  const ref = () => field.find((n) => n.type === 'input').ref
  assert.equal(ref(), ref())
  unmount()
})

test('M7 书架异步换序只复位冷启动首屏，保护触摸、滚轮、历史恢复和后续刷新', (t) => {
  const root = { dataset: {} }
  mockGlobals(t, {
    document: { documentElement: root }, window: new EventTarget(), matchMedia: () => ({ matches: true }),
  })
  for (const intent of ['cold', 'touch', 'wheel', 'history', 'popstate']) {
    root.dataset = intent === 'history' ? { historyRestore: 'true' } : {}
    const props = { books: [{ name: '甲' }], category: '', loading: true, select() {} }
    const view = mount(() => Bookshelf(props))
    const rail = view.find((n) => n.props.className === 'shelf-rail')
    const strip = rail.ref.current = { scrollLeft: 562 }
    if (intent === 'touch') rail.onPointerDown()
    if (intent === 'wheel') rail.onWheel({ deltaX: 35 })
    if (intent === 'popstate') window.dispatchEvent(new Event('popstate'))
    props.loading = false
    props.books.unshift({ name: '乙' })
    view.draw()
    assert.equal(strip.scrollLeft, intent === 'cold' ? 0 : 562, intent)
    strip.scrollLeft = 310
    props.books.unshift({ name: '丙' })
    view.draw()
    assert.equal(strip.scrollLeft, 310)
    unmount()
  }
  assert.match(source('styles/blog-library.css'), /\.shelf-rail\s*{[^}]*overflow-anchor: none/)
})

test('M7 仅在手机为阅读时长和时间线留空间，唱片维持右侧锚点', () => {
  const css = source('styles/audio.css')
  assert.match(css, /@media \(max-width: 640px\)\s*{[^{]*\.blog-results \.post-list a,\s*\.about-grid \.bio \.timeline\s*{\s*padding-inline-end:/)
  assert.match(css, /\.audio-capsule\s*{[^}]*right: 0;/)
  assert.doesNotMatch(css, /data-dock=.left/)
  assert.match(source('layouts/BaseLayout.astro'), /transition:persist="player"/)
})
