import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { getEventListeners } from 'node:events'
import { runInNewContext } from 'node:vm'
import { execFileSync } from 'node:child_process'
import { mockGlobals, mount, text, walk } from './helpers/components.mjs'
import { unmount } from './helpers/draft-hooks.mjs'

const { default: Bookshelf } = await import('../src/components/blog/Bookshelf.tsx')
const { default: Dashboard } = await import('../src/components/studio/Dashboard.tsx')
const { default: NowPlaying } = await import('../src/components/bento/NowPlaying.tsx')
const { Rows, RowTools, Field } = await import('../src/components/studio/SettingsFields.tsx')
const { useSiteSettings } = await import('../src/components/studio/useSiteSettings.ts')
const { useLiveSetting } = await import('../src/lib/useLiveSetting.ts')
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
    document: Object.assign(new EventTarget(), { documentElement: root }), window: new EventTarget(), matchMedia: () => ({ matches: true }),
  })
  for (const intent of ['cold', 'touch', 'native-scroll', 'wheel', 'history', 'popstate']) {
    root.dataset = intent === 'history' ? { historyRestore: 'true' } : {}
    const props = { books: [{ name: '甲' }], category: '', loading: true, select() {} }
    const view = mount(() => Bookshelf(props))
    const rail = view.find((n) => n.props.className === 'shelf-rail')
    const strip = rail.ref.current = { scrollLeft: 562 }
    if (intent === 'touch') {
      rail.onPointerDown({ pointerId: 1, clientX: 180, clientY: 20 })
      rail.onPointerMove({ pointerId: 1, clientX: 120, clientY: 24 })
    }
    if (intent === 'native-scroll') {
      rail.onPointerDown({ pointerId: 1, clientX: 180, clientY: 20 })
      rail.onPointerCancel()
      rail.onScroll({ currentTarget: strip })
    }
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

test('E1 硬后退只标记首个文档，随后的 push 和 replace 可复位，traverse 保留历史位置', (t) => {
  const root = { dataset: {} }
  const doc = Object.assign(new EventTarget(), { documentElement: root })
  const performance = { getEntriesByType: () => [{ type: 'back_forward' }] }
  mockGlobals(t, { document: doc, window: new EventTarget(), performance, matchMedia: () => ({ matches: true }) })
  const script = source('layouts/BaseLayout.astro').match(/<script is:inline>([\s\S]*?)<\/script>/)[1]
  runInNewContext(script, { document, window, performance, location: new URL('https://example.test/about/') })
  assert.equal(root.dataset.historyRestore, 'true')
  for (const navigationType of ['push', 'traverse', 'replace']) {
    const next = { dataset: {} }
    doc.dispatchEvent(Object.assign(new Event('astro:before-swap'), {
      navigationType, newDocument: { documentElement: next }, to: new URL('https://example.test/blog/'),
    }))
    root.dataset = next.dataset
    assert.equal(root.dataset.historyRestore, navigationType === 'traverse' ? 'true' : undefined)
    const props = { books: [{ name: '旧' }], category: '', loading: true }
    const view = mount(() => Bookshelf(props))
    const strip = view.find((n) => n.props.className === 'shelf-rail').ref.current = { scrollLeft: 612 }
    props.books.unshift({ name: '新' })
    props.loading = false
    view.draw()
    assert.equal(strip.scrollLeft, navigationType === 'traverse' ? 612 : 0)
    unmount()
  }
})

test('E1 轻触、微小抖动和竖向滚动不锁定书架，真实横向意图仍被保留', (t) => {
  mockGlobals(t, { document: Object.assign(new EventTarget(), { documentElement: { dataset: {} } }), window: new EventTarget(),
    matchMedia: () => ({ matches: true }) })
  for (const [dx, dy, keep] of [[0, 0, false], [9, 0, false], [16, 46, false], [40, 6, true]]) {
    const props = { books: [{ name: '甲' }], category: '', loading: true }
    const view = mount(() => Bookshelf(props))
    const rail = view.find((n) => n.props.className === 'shelf-rail')
    const strip = rail.ref.current = { scrollLeft: 0 }
    rail.onPointerDown({ pointerId: 2, clientX: 160, clientY: 90 })
    if (dx || dy) rail.onPointerMove({ pointerId: 2, clientX: 160 - dx, clientY: 90 - dy })
    rail.onPointerUp?.()
    strip.scrollLeft = 612
    props.books.unshift({ name: '乙' })
    props.loading = false
    view.draw()
    assert.equal(strip.scrollLeft, keep ? 612 : 0, 'dx=' + dx + ', dy=' + dy)
    unmount()
  }
})

test('E3 专栏初读在途时续登立即换令牌，迟到的 401 不能释放新锁或触发二次登录', async (t) => {
  t.after(unmount)
  const calls = [], doc = new EventTarget()
  let expired = 0
  doc.addEventListener('kumoma:auth-expired', () => expired++)
  mockGlobals(t, {
    document: doc,
    fetch: (path, init) => {
      const pending = Promise.withResolvers()
      calls.push({ path, token: init.headers.get('Authorization'), signal: init.signal, ...pending })
      return pending.promise
    },
  })
  const props = { section: 'columns', token: 'old', setDirty() {} }
  const view = mount(() => useSiteSettings(props, () => ({ items: [] })))
  assert.equal(view.draw().job, 'load')
  props.token = 'renewed'
  view.draw()
  calls[0].resolve(Response.json({ detail: '过期' }, { status: 401 }))
  assert.deepEqual(calls.map((c) => c.token), ['Bearer old', 'Bearer renewed'])
  assert.ok(calls.every((c) => c.path === '/api/studio/columns'))
  assert.ok(calls[0].signal.aborted)
  const waiting = await view.flush()
  assert.equal(waiting.job, 'load')
  assert.equal(waiting.error, '')
  assert.equal(expired, 0)
  assert.equal(await waiting.load(), false)
  calls[1].resolve(Response.json({ items: [], configured: true, updated_at: 'new-version' }))
  const done = await view.flush()
  assert.equal(done.version, 'new-version')
  assert.equal(done.job, undefined)
  assert.equal(calls.length, 2)
})

test('E3 专栏广播发送失败仍关闭通道，关闭抛错也能卸载公开页监听', async (t) => {
  const doc = new EventTarget()
  let closed = 0
  class Channel {
    postMessage() { throw Error('send disabled') }
    close() { closed++; throw Error('close disabled') }
  }
  mockGlobals(t, {
    document: doc, window: { BroadcastChannel: Channel }, BroadcastChannel: Channel,
    fetch: async () => Response.json({ items: [], configured: true, updated_at: 'v1' }),
  })
  const props = { section: 'columns', token: 'test', setDirty() {}, setSaving() {} }
  const view = mount(() => useSiteSettings(props, () => ({ items: [] })))
  assert.equal(await (await view.flush()).save(), true)
  assert.equal(view.draw().error, '')
  assert.equal(closed, 1)
  unmount()
  const home = mount(() => useLiveSetting('columns'))
  await home.flush()
  assert.equal(getEventListeners(doc, 'visibilitychange').length, 1)
  unmount()
  assert.equal(closed, 2)
  assert.equal(getEventListeners(doc, 'visibilitychange').length, 0)
})

test('E6 Rows 使用同一空模板连续添加两行，键独立且重绘稳定', () => {
  const props = { title: '技能', items: [], limit: 6, empty: { name: '' }, children: () => null,
    change: (items) => { props.items = items } }
  const rows = () => walk(Rows(props))
  const keys = () => rows().filter((n) => n.props.className === 'desk-record').map((n) => n.key)
  const add = () => rows().find((n) => n.type === 'button' && text(n) === '添加技能').props.onClick()
  add()
  const first = keys()[0]
  add()
  const ids = keys()
  assert.notEqual(props.items[0], props.items[1])
  assert.equal(ids[0], first)
  assert.ok(ids.every((key) => key != null))
  assert.equal(new Set(ids).size, 2)
  assert.deepEqual(keys(), ids)
  assert.deepEqual(props.items, [{ name: '' }, { name: '' }])
})

test('E6 siteInstant 在不同时区按东八区解释旧时间，保留显式偏移', () => {
  const script = [
    "import { siteInstant } from './src/lib/siteDate.ts'",
    "const dates = ['2026-06-01 02:30:00', '2026-06-01T02:30', '2026-06-01T02:30:00-04:00']",
    'console.log(JSON.stringify(dates.map((date) => siteInstant(date).toISOString())))',
  ].join('\n')
  for (const TZ of ['UTC', 'Asia/Shanghai', 'America/Los_Angeles']) {
    const data = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
      env: { ...process.env, TZ }, encoding: 'utf8',
    })
    assert.deepEqual(JSON.parse(data),
      ['2026-05-31T18:30:00.000Z', '2026-05-31T18:30:00.000Z', '2026-06-01T06:30:00.000Z'], TZ)
  }
})

test('M7 仅在手机为阅读时长和时间线留空间，唱片维持右侧锚点', () => {
  const css = source('styles/audio.css')
  assert.match(css, /@media \(max-width: 640px\)\s*{[^{]*\.blog-results \.post-list a,\s*\.about-grid \.bio \.timeline\s*{\s*padding-inline-end:/)
  assert.match(css, /\.audio-capsule\s*{[^}]*right: 0;/)
  assert.doesNotMatch(css, /data-dock=.left/)
  assert.match(source('layouts/BaseLayout.astro'), /transition:persist="player"/)
})
