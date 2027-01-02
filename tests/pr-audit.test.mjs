import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { setImmediate } from 'node:timers/promises'
import { marked } from 'marked'
import { mathLexer } from '../src/lib/mathTokens.ts'
import highlighter from '../src/lib/highlight.ts'
import { upload } from '../src/lib/api.ts'
import { parseMarkdown } from '../src/lib/importMarkdown.ts'
import { playableVideo } from '../src/lib/video.ts'
import { mockGlobals, mount, text, walk } from './helpers/components.mjs'
import { unmount } from './helpers/draft-hooks.mjs'

const { default: SearchModal } = await import('../src/components/layout/SearchModal.tsx')
// Node 不加载样式表，徽章 CSS 本身由下方规则和浏览器几何测试分别验证。
const styleHook = registerHooks({
  load(url, context, next) {
    if (url === new URL('../src/styles/honors.css', import.meta.url).href)
      return { shortCircuit: true, format: 'module', source: '' }
    return next(url, context)
  },
})
const { default: ResumeLive } = await import('../src/components/ResumeLive.tsx')
styleHook.deregister()
const { defaultResume } = await import('../src/lib/showcase.ts')
const { default: Moderation } = await import('../src/components/studio/Moderation.tsx')
const { default: Catalog } = await import('../src/components/studio/CatalogDesk.tsx')
const { default: Library } = await import('../src/components/studio/ArticleLibrary.tsx')
const { default: Workspace } = await import('../src/components/studio/EditorWorkspace.tsx')
const { default: Dashboard } = await import('../src/components/studio/Dashboard.tsx')
const { useMediaPages } = await import('../src/components/studio/useMediaPages.ts')
const source = (file) => readFileSync(new URL('../' + file, import.meta.url), 'utf8')
const fire = (type, args) => Object.assign(new Event(type, { cancelable: true }), args)
const label = (v, name) => v.find((n) => n.props['aria-label'] === name)
const change = (v, name, value) => label(v, name).onChange({ target: { value } })
const media = (id) => ({ id, url: '/uploads/' + id, filename: '图-' + id, mime_type: 'image/png',
  size_bytes: 10, created_at: '2026-01-01' })
const mediaResponse = (rows, count) => Response.json(rows, { headers: { 'X-Total-Count': String(count) } })

test('P0-1 与 P1-6 专注模式和组合键不打开搜索，静态索引失败仍拉取作品，等待和重开不闪回示例', async (t) => {
  t.after(unmount)
  const calls = []
  const index = [
    { title: '旧游戏', type: '作品', href: '/works/old/', keywords: '游戏' },
    { title: '旧立绘', type: '素材', href: '/assets/#old', keywords: '画廊' },
    { title: '有效立绘', type: '素材', href: '/assets/#photo', keywords: '画廊' },
  ]
  const work = { slug: 'online', name: '云间', kind: 'game', subtitle: '拾秋', tags: ['引擎'],
    frontend: ['Vue'], backend: ['Java', 'FastAPI'], engine: 'Godot' }
  const remote = Promise.withResolvers()
  const doc = Object.assign(new EventTarget(), {
    documentElement: { dataset: { studioFocus: 'true' } }, getElementById: () => null, querySelector: () => null,
  })
  let indexFails = true, assetsFail = true, hidePhoto = false
  mockGlobals(t, {
    document: doc, window: new EventTarget(),
    fetch: async (url) => {
      calls.push(url)
      if (url === '/search-index.json') return indexFails ? new Response(null, { status: 503 }) : Response.json(index)
      if (url === '/api/posts') return Response.json([])
      if (url === '/api/assets') return assetsFail ? new Response(null, { status: 503 })
        : Response.json({ items: [], hidden_static_ids: hidePhoto ? ['old', 'photo'] : ['old'] })
      if (url === '/api/works') return remote.promise
      throw Error(url)
    },
  })
  const v = mount(SearchModal)
  function key(opts) {
    const e = fire('keydown', { key: 'k', ctrlKey: true, ...opts })
    window.dispatchEvent(e)
    v.draw()
    return e.defaultPrevented
  }
  assert.equal(key(), false)
  delete doc.documentElement.dataset.studioFocus
  for (const modifier of ['altKey', 'shiftKey', 'isComposing']) assert.equal(key({ [modifier]: true }), false)
  assert.deepEqual(calls, [])
  assert.equal(key(), true)
  await v.flush()
  assert.ok(calls.includes('/api/works') && calls.includes('/api/assets'))
  assert.match(text(v.draw()), /搜索索引暂不可用/)
  indexFails = false
  v.button('重试').onClick()
  v.draw()
  await v.flush()
  assert.doesNotMatch(text(v.draw()), /旧游戏|旧立绘|有效立绘/)
  remote.resolve(Response.json({ items: [work, { ...work, name: '相册', kind: 'ai', slug: 'ai' },
    { ...work, name: '助手', kind: 'skill', slug: 'skill' }], hidden_static_slugs: ['old'] }))
  await v.flush()
  for (const [word, title] of [['Java', '云间 · 拾秋'], ['AI 应用', '相册'], ['Agent Skill', '助手'],
    ['Godot', '云间'], ['FastAPI', '云间'], ['Vue', '云间']]) {
    change(v, '搜索关键词', word)
    assert.ok(text(v.draw()).includes(title), word)
  }
  assetsFail = false
  v.button('重试').onClick()
  await v.flush()
  doc.dispatchEvent(new Event('astro:before-preparation'))
  v.draw()
  key()
  assert.match(text(v.draw()), /有效立绘/)
  assert.doesNotMatch(text(v.draw()), /旧游戏|旧立绘/)
  await v.flush()
  assert.equal(calls.filter((url) => url === '/api/works').length, 1)
  assert.equal(calls.filter((url) => url === '/api/assets').length, 3)
  hidePhoto = true
  doc.dispatchEvent(new CustomEvent('kumoma:catalog-saved', { detail: 'assets' }))
  assert.doesNotMatch(text(v.draw()), /有效立绘/)
  await v.flush()
  assert.doesNotMatch(text(v.draw()), /有效立绘/)
  assert.equal(calls.filter((url) => url === '/api/works').length, 1)
  assert.equal(calls.filter((url) => url === '/api/assets').length, 4)
})

test('持久化搜索每次重新打开只补拉失败目录，等待中不重发，成功后继续复用', async (t) => {
  t.after(unmount)
  const doc = Object.assign(new EventTarget(), {
    documentElement: { dataset: {} }, getElementById: () => null, querySelector: () => null,
  })
  const delayed = Promise.withResolvers()
  let works = 0, assets = 0
  mockGlobals(t, {
    document: doc, window: new EventTarget(),
    fetch: async (url) => {
      if (url === '/api/works') return ++works === 1 ? new Response(null, { status: 503 }) : delayed.promise
      if (url === '/api/assets') return ++assets === 1 ? new Response(null, { status: 503 })
        : Response.json({ items: [{ id: 'new', name: '云霞贴纸', category: '素材' }] })
      return Response.json([])
    },
  })
  const v = mount(SearchModal)
  const reopen = async () => {
    doc.dispatchEvent(new Event('astro:before-preparation'))
    v.draw()
    window.dispatchEvent(fire('keydown', { key: 'k', ctrlKey: true }))
    v.draw()
    await v.flush()
  }
  label(v, '站内搜索 Ctrl K').onClick()
  v.draw()
  await v.flush()
  await v.flush()
  assert.deepEqual([works, assets], [1, 1])
  await reopen()
  assert.deepEqual([works, assets], [2, 2])
  assert.match(text(v.draw()), /云霞贴纸/)
  assert.doesNotMatch(text(v.draw()), /部分作品或素材暂不可用/)
  await reopen()
  assert.deepEqual([works, assets], [2, 2])
  delayed.resolve(Response.json({ items: [], hidden_static_slugs: ['old'] }))
  await v.flush()
  await reopen()
  assert.deepEqual([works, assets], [2, 2])
  assert.doesNotMatch(text(v.draw()), /暂不可用/)
})

test('P0-2 文件冲突窗跟随登录门暂停，配置引用不显示零篇文章、零条微动态', async (t) => {
  t.after(unmount)
  mockGlobals(t, { confirm: () => true, fetch: async (_, opts) => opts.method === 'GET' ?
    mediaResponse([media(1)], 1) : Response.json({ detail: {
      code: 'MEDIA_IN_USE', posts: [], notes: [], settings: ['简历'],
    } }, { status: 409 }) })
  let suspended = false
  const view = mount(() => Moderation({ token: 'unit', mode: 'media', suspended }))
  await view.flush()
  view.button('删除').onClick()
  await view.flush()
  const dialog = () => view.find((n) => n.props.title === '文件仍在使用')
  assert.equal(dialog().suspended, false)
  suspended = true
  assert.equal(dialog().suspended, true)
  assert.doesNotMatch(text(view.draw()), /0 篇文章|0 条微动态/)
  suspended = false
  assert.equal(dialog().suspended, false)
  view.button('取消').onClick()
  assert.equal(dialog(), undefined)
  const studio = source('src/components/studio/Studio.tsx')
  assert.match(studio, /<Moderation\b[^>]*suspended=\{expired \|\| navigating\}/)
  assert.match(studio, /if \(!expired \|\| navigating\) return[\s\S]+?\.focus\(\{ preventScroll: true \}\)/)
  assert.match(studio, /closest\('\.gate-form'\)\?\.scrollIntoView\(\{ block: 'center'/)
})

test('P1-1/2 荣誉渐变无嵌套选择器，年份与证书分开，纸质版隐藏按钮', () => {
  const css = source('src/styles/honors.css')
  const background = css.match(/\.honor-badges li \{[^}]*background:([^;]*);/)?.[1]
  assert.match(background, /repeating-linear-gradient\([^;]*,\s*linear-gradient\(/)
  assert.doesNotMatch(background, /honor-badges/)
  assert.doesNotMatch(css.match(/\.honor-badges small\s*{([^}]+)}/)?.[1], /position:\s*absolute/)
  assert.match(css, /li:has\(\.certificate\) div\s*\{[^}]*padding-right: 48px/)
  assert.match(css, /@media print\s*\{\s*\.honor-badges \.certificate\s*\{\s*display: none/)
})

test('P1-3 素材卡和首页只为内置 Kumo 立绘调整构图', () => {
  for (const file of ['home', 'library']) {
    const css = source('src/styles/' + file + '.css')
    assert.doesNotMatch(css, /(?:\.thumbs a|\.asset-tile):first-child/)
    assert.match(css, /img\[src='\/images\/avatar\/kumo\.webp'\]/)
  }
})

function formulas(s) {
  const parser = mathLexer('test-')
  const html = marked.parser(parser.lex(s))
  return { html, tex: parser.formulas.map((f) => f.tex.trim()) }
}

test('P1-4 多行块抢在 Markdown 列表、标题、引用前解析，保留缩进代码和相邻段落', () => {
  for (const line of ['+ 2\n- 3', '> 0', '# n', '- item']) {
    const result = formulas('前言 $x$\n$$\nx = 1\n' + line + '\n$$\n后文 $y$')
    assert.deepEqual(result.tex, ['x', 'x = 1\n' + line, 'y'])
    assert.doesNotMatch(result.html, /<blockquote|<ul>|<h1>/)
    assert.match(result.html, /后文/)
  }
  assert.deepEqual(formulas('    $$\n    + 2\n    $$').tex, [])
  assert.deepEqual(formulas('~~~math\n$$\nx\n+ 3\n$$\n~~~').tex, [])
})

test('P1-4 货币和环境变量不吞掉后面的有效行内公式', () => {
  for (const line of ['echo $HOME/$PATH and $FOO:$BAR', '$100/$month', 'text$x$', 'A1$x$', '_$x$',
    '$x$1', '$x$A', '$x$_', '$x$${var}', '$x$$', '$100.50']) assert.deepEqual(formulas(line).tex, [], line)
  assert.deepEqual(formulas('$5-off ($x+1$)，$x$的值。').tex, ['x+1', 'x'])
  assert.deepEqual(formulas('前 $2+3$，$a_1$。').tex, ['2+3', 'a_1'])
})

test('P1-5 Java、C、C++ 两种别名、Go 和 Shell 均产生高亮标记', () => {
  for (const [language, code] of Object.entries({ java: 'public class Test {}', cpp: 'int main() {}',
    'c++': 'class Sample {};', c: 'int main(void) {}', go: 'package main', shell: 'echo "$HOME"' })) {
    assert.match(highlighter.highlight(code, { language }).value, /class="hljs-/)
  }
})

test('P1-11 筛选态禁止移动，未筛选时边界下移自动多显示一行', (t) => {
  t.after(unmount)
  let value = { items: Array.from({ length: 27 }, (_, i) => ({
    id: 'test-' + i, name: '素材' + i, category: '风景', image: '/images/x',
  })), hidden_static_ids: [] }
  const view = mount(() => Catalog({ value, editor: null, edit: (next) => { value = next } }))
  const rows = () => walk(view.draw()).filter((n) => n.type?.name === 'RowTools')
  change(view, '筛选素材分类', '风景')
  assert.match(text(view.draw()), /清空筛选后可调整顺序/)
  const controls = rows()[1]
  const buttons = walk(controls.type(controls.props)).filter((n) => n.type === 'button')
  assert.deepEqual(buttons.slice(0, 2).map((n) => n.props.disabled), [true, true])
  change(view, '筛选素材分类', '')
  rows()[23].props.move(1)
  assert.equal(rows().length, 25)
  assert.equal(value.items[24].id, 'test-23')
})

test('P1-11 重命名接管另一静态推荐位时互斥，继续输入后恢复另一位', (t) => {
  t.after(unmount)
  let value = { items: [{ name: '一', slug: 'one', kind: 'ai', highlights: [], screenshots: [] }],
    featured_slug: 'one', secondary_slug: 'tea-ledger', hidden_static_slugs: [] }
  const view = mount(() => {
    const tree = Catalog({ value, editor: 0, edit: (next) => { value = next } })
    const editor = walk(tree).find((n) => n.type?.name === 'WorkEditor')
    return editor.type(editor.props)
  })
  const changeSlug = (slug) => view.find((n) => n.props.name === 'slug').onChange(slug)
  changeSlug('tea-ledger')
  assert.equal(value.featured_slug, 'tea-ledger')
  assert.equal(value.secondary_slug, '')
  changeSlug('two')
  assert.equal(value.secondary_slug, 'tea-ledger')
})

test('P1-12 图床按 before_id 续页，原地删项且重试准确区分刷新和续页', async (t) => {
  t.after(unmount)
  let failure = false
  const cursors = []
  mockGlobals(t, { fetch: async (path) => {
    const cursor = new URL(path, 'http://localhost').searchParams.get('before_id')
    cursors.push(cursor)
    if (failure) return Response.json({ detail: '失败' }, { status: 503 })
    return mediaResponse(Array.from({ length: cursor ? 2 : 24 }, (_, i) => media((cursor ? 2 : 26) - i)), 26)
  } })
  const view = mount(() => useMediaPages('unit'))
  await view.flush()
  failure = true
  await view.draw().next()
  assert.equal(view.draw().error, '失败')
  failure = false
  await view.draw().retry()
  assert.equal(view.draw().data.length, 26)
  view.draw().remove(media(21))
  assert.equal(view.draw().total, 25)
  assert.equal(view.draw().data.at(-1).id, 1)
  failure = true
  await view.draw().reload()
  assert.equal(view.draw().error, '失败')
  failure = false
  await view.draw().retry()
  assert.deepEqual(cursors, [null, '3', '3', null, null])
  assert.equal(view.draw().data.length, 24)
})

test('P1-12 另一标签删掉已显示项，实时总数恰好等于整页条数时仍能翻到最后一张', async (t) => {
  t.after(unmount)
  mockGlobals(t, { fetch: async (path) => {
    const before = Number(new URL(path, 'http://localhost').searchParams.get('before_id') || 50)
    const rows = Array.from({ length: Math.min(24, before - 1) }, (_, i) => media(before - 1 - i))
    return mediaResponse(rows, before === 50 ? 49 : 48)
  } })
  const view = mount(() => useMediaPages('unit'))
  await view.flush()
  await view.draw().next()
  assert.equal(view.draw().more, true)
  await view.draw().next()
  assert.equal(view.draw().more, false)
  assert.equal(view.draw().data.at(-1).id, 1)
})

test('P1-12 近况冲突可重新读取，读取失败不清脏标记和原有内容', async (t) => {
  t.after(unmount)
  const flags = []
  const props = { token: 'owner', setDirty: (dirty) => flags.push(dirty) }
  const editor = walk(Dashboard(props)).find((n) => n.type?.name === 'NowEditor')
  let reads = 0
  mockGlobals(t, {
    FormData: class { get() { return '1' } },
    fetch: async (_, init) => {
      if (init.method === 'PUT') return Response.json({ detail: '近况冲突' }, { status: 409 })
      if (++reads === 2) return Response.json({ detail: '暂时离线' }, { status: 500 })
      return Response.json({ focus: '近况' + reads, updated_at: 'v' + reads })
    },
  })
  const view = mount(() => editor.type(editor.props))
  await view.flush()
  const form = () => view.find((n) => n.type === 'form')
  const focus = () => view.find((n) => n.props.name === 'focus').defaultValue
  form().onChange()
  await form().onSubmit({ preventDefault() {} })
  assert.match(text(view.draw()), /近况冲突/)
  view.button('读取最新版').onClick()
  await view.flush()
  assert.equal(focus(), '近况1')
  assert.deepEqual(flags, [true])
  view.button('读取最新版').onClick()
  await view.flush()
  assert.equal(focus(), '近况3')
  assert.deepEqual(flags, [true, false])
  assert.equal(view.button('读取最新版'), undefined)
})

test('P1-13 切换文章或卸载期间中止上传队列，旧回包不可插入已销毁的编辑器', async (t) => {
  const calls = []
  const inputs = []
  const pending = []
  mockGlobals(t, {
    document: new EventTarget(), matchMedia: () => Object.assign(new EventTarget(), { matches: false }),
    fetch: (_, opts) => {
      inputs.push(opts.signal)
      const response = Promise.withResolvers()
      pending.push(response)
      return response.promise
    },
  })
  for (const [i, exit] of ['change', 'unmount'].entries()) {
    const model = {
      draft: { title: '原稿', content_md: '正文' }, titleLength: 2, choices: [],
      epoch: 0, begin: () => true, end() {},
    }
    const v = mount(() => Workspace({ model, initialView: 'edit', token: 'owner', active: true }))
    v.find((n) => n.props.onReady).onReady({
      reserveImages: () => [0, 1], insertImages: () => calls.push('insert'),
    })
    const file = new File(['pic'], 'test.png', { type: 'image/png' })
    label(v, '插入图片').onChange({ target: { files: [file, file], value: '' } })
    if (exit === 'change') {
      model.epoch++
      v.draw()
    } else unmount()
    assert.equal(inputs[i].aborted, true)
    pending[i].resolve(Response.json(media(1)))
    await setImmediate()
    assert.equal(inputs.length, i + 1)
    assert.deepEqual(calls, [])
    unmount()
  }
})

test('P2 文章列表暂停时不生成隐藏行，重返后保留搜索和分页，过期专栏回退全部', (t) => {
  t.after(unmount)
  let suspended = false
  const model = { entries: Array.from({ length: 52 }, (_, id) => ({
    id, title: '文章' + id, slug: 'item-' + id, status: 'draft',
    updated_at: '2026-01-01', columns: [id ? '文档' : '游戏'],
  })) }
  const view = mount(() => Library({ model, suspended }))
  change(view, '搜索文章', '文章')
  change(view, '筛选专栏', '文档')
  view.button('展开全部').onClick()
  const count = () => walk(view.draw()).filter((n) => n.props.className === 'entry-title').length
  assert.equal(count(), 51)
  suspended = true
  assert.equal(count(), 0)
  suspended = false
  assert.equal(label(view, '搜索文章').value, '文章')
  assert.equal(count(), 51)
  model.entries = model.entries.slice(0, 1)
  assert.equal(count(), 1)
})

test('P2 空 MIME 图片按扩展名补齐，空文件与伪装格式不会发请求', async (t) => {
  const uploads = []
  mockGlobals(t, { fetch: async (_, init) => {
    uploads.push(init.body.get('file'))
    return Response.json(media(1))
  } })
  await upload(new File(['x'], '画稿.JpEg'), 'unit')
  assert.equal(uploads[0].name, '画稿.JpEg')
  assert.equal(uploads[0].type, 'image/jpeg')
  await assert.rejects(upload(new File([], 'empty.png'), 'unit'), { status: 400 })
  await assert.rejects(upload(new File(['x'], 'bad.svg'), 'unit'), { status: 415 })
  assert.equal(uploads.length, 1)
})

test('P2 空字符串连载序号和关联作品导入后使用空值，视频查询串可含编码空格', () => {
  const article = parseMarkdown('导入.md', '---\nseries_order: ""\nrelated_projects: ""\n---\n正文')
  assert.equal(article.series_order, null)
  assert.deepEqual(article.related_projects, [])
  const src = '/videos/one.mp4?q=two%20words'
  assert.equal(playableVideo(src), src)
  assert.equal(playableVideo('/videos/one%20two.mp4'), undefined)
  assert.equal(playableVideo('/videos/one.mp4?q=%0a'), undefined)
})

test('P2 简历读取失败允许重试，打印展开只恢复本次改动，站内链接留在当前标签', async (t) => {
  t.after(unmount)
  const window = new EventTarget()
  const rows = [{ open: true }, { open: false }, { open: false }]
  const data = defaultResume()
  data.experiences[0].demo_url = '/demos/demo/'
  data.experiences[0].source_url = 'https://example.invalid/owner/repo'
  let attempt = 0
  mockGlobals(t, {
    window,
    document: { querySelectorAll: (selector) => {
      assert.equal(selector, '.resume-project details:not([open])')
      return rows.filter((row) => !row.open)
    } },
    fetch: async (path) => {
      if (path === '/api/works') return Response.json({ items: [], hidden_static_slugs: [] })
      return ++attempt === 1 ? new Response(null, { status: 503 }) : Response.json({ ...data, configured: true })
    },
  })
  const view = mount(ResumeLive)
  await view.flush()
  assert.match(text(view.draw()), /在线简历暂时无法读取/)
  view.button('重新读取').onClick()
  await view.flush()
  assert.equal(view.button('重新读取'), undefined)
  const local = view.find((n) => n.props.href === '/demos/demo/')
  const external = view.find((n) => n.props.href === 'https://example.invalid/owner/repo')
  assert.equal(local.target, undefined)
  assert.equal(external.target, '_blank')
  assert.equal(external.rel, 'noopener noreferrer')
  for (let i = 0; i < 2; i++) window.dispatchEvent(new Event('beforeprint'))
  assert.ok(rows.every((row) => row.open))
  window.dispatchEvent(new Event('afterprint'))
  assert.deepEqual(rows.map((row) => row.open), [true, false, false])
})

test('P2 Nginx 只跳转到配置的主机，上传文件与备份分别使用独立超时', () => {
  const nginx = source('deploy/nginx.conf.example')
  assert.match(nginx, /return 301 https:\/\/example\.com\$request_uri;/)
  assert.doesNotMatch(nginx, /return 301 .*?\$host/)
  assert.match(nginx, /location = \/api\/studio\/upload\/file\s*{[^}]*proxy_read_timeout 120s;/)
  assert.match(nginx, /\/var\/lib\/kumoma.*0700.*kumoma:kumoma/)
})
