import test from 'node:test'
import assert from 'node:assert/strict'
import { parseMarkdown, importMarkdown, MarkdownHeaderError } from '../src/lib/importMarkdown.ts'
import { api, ApiError } from '../src/lib/api.ts'
import { audioPolicy, isStudioPath } from '../src/lib/audioPolicy.ts'
import {
  linkScroll,
  markdownHeadings,
  mappedScroll,
  scrollAnchors,
  syncEnabled,
} from '../src/lib/scrollSync.ts'
import {
  autosavePlan,
  blankArticle,
  changedLines,
  cleanSnapshots,
  listSnapshots,
  newDraftId,
  readSnapshot,
  removeSnapshot,
  snapshotDiffers,
  snapshotKey,
  snapshotTTL,
  writeSnapshot,
} from '../src/lib/studioSnapshots.ts'
import { formatChange } from '../src/lib/studioMarkdown.ts'

test('大纲遵循 ATX 标题和围栏长度，代码、行内 # 与缩进代码不生成锚点', () => {
  const source = [
    '# 云隙',
    '说明 # 行内',
    '````python',
    '# 注释',
    '```',
    '## 仍在代码中',
    '````',
    '  ## 茶   ##',
    '~~~toml',
    '# 注释',
    '```',
    '~~~',
    '###### 光',
    '####### 超出',
    '    # 缩进',
    '#NoSpace',
  ]
  assert.deepEqual(markdownHeadings(source.join('\r\n')), [
    { line: 1, level: 1, title: '云隙' },
    { line: 8, level: 2, title: '茶' },
    { line: 13, level: 6, title: '光' },
  ])
})

test('大纲只定位顶层 ATX 和 Setext，跳过注释、引用、列表与 HTML 内部标题', () => {
  const rows = [
    '<!--',
    '# 假标题',
    '-->',
    '',
    '章节',
    '===',
    '',
    '> ## 引用',
    '',
    '- # 列表',
    '',
    '<h2>HTML</h2>',
    '',
    '## 重名',
    '',
    '尾章',
    '---',
    '',
    '## 重名',
  ]
  assert.deepEqual(markdownHeadings(rows.join('\r\n')), [
    { line: 5, level: 1, title: '章节' },
    { line: 14, level: 2, title: '重名' },
    { line: 16, level: 2, title: '尾章' },
    { line: 19, level: 2, title: '重名' },
  ])
})
test('慢帧后才释放同步锁，按源行匹配部分已渲染的标题，用户滚动可随时接管', (t) => {
  const frames = new Map(),
    timers = new Map()
  let seq = 0
  for (const [key, value] of Object.entries({
    requestAnimationFrame: (fn) => {
      frames.set(++seq, fn)
      return seq
    },
    cancelAnimationFrame: (id) => frames.delete(id),
    window: {
      setTimeout: (fn, delay) => {
        assert.equal(delay, 80)
        timers.set(++seq, fn)
        return seq
      },
    },
    clearTimeout: (id) => timers.delete(id),
  })) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true })
    t.after(() => (old ? Object.defineProperty(globalThis, key, old) : delete globalThis[key]))
  }
  const flush = () => {
    const pending = [...frames.values()]
    frames.clear()
    pending.forEach((fn) => fn())
  }
  const pane = () =>
    Object.assign(new EventTarget(), {
      scrollTop: 0,
      scrollHeight: 1100,
      clientHeight: 100,
      getBoundingClientRect: () => ({ top: 0 }),
    })
  const editor = pane(),
    preview = pane()
  preview.querySelectorAll = () => [
    { dataset: { sourceLine: '12' }, getBoundingClientRect: () => ({ top: 612 - preview.scrollTop }) },
  ]
  preview.scrollTop = 600
  const stop = linkScroll(
    editor,
    preview,
    () =>
      new Map([
        [4, 80],
        [12, 400],
      ]),
    () => false,
    'preview',
  )
  assert.equal(timers.size, 0)
  flush()
  assert.equal(editor.scrollTop, 400)
  assert.equal(timers.size, 1)
  editor.dispatchEvent(new Event('scroll'))
  assert.equal(frames.size, 0)
  editor.dispatchEvent(new Event('wheel'))
  editor.scrollTop = 200
  editor.dispatchEvent(new Event('scroll'))
  flush()
  assert.equal(preview.scrollTop, 300)
  stop()
  preview.dispatchEvent(new Event('scroll'))
  assert.equal(frames.size + timers.size, 0)
})
test('分割线自动补齐空行，已有空行不重复，前一段不转为 Setext 标题', () => {
  for (const before of ['序言', '序言\n', '序言\n\n']) {
    const { changes } = formatChange('divider', before, { from: before.length, to: before.length })
    assert.equal(before + changes.insert, '序言\n\n---\n')
    assert.deepEqual(markdownHeadings(before + changes.insert), [])
  }
})
test('滚动锚点首尾对齐、逐段双向插值，忽略重复和不可达的锚点', () => {
  const points = scrollAnchors([0, 50, 150, 160, 500], [40, 200, 280, 280, 310], {
    editor: 200,
    preview: 400,
  })
  assert.deepEqual(points, [
    { editor: 0, preview: 0 },
    { editor: 50, preview: 200 },
    { editor: 150, preview: 280 },
    { editor: 200, preview: 400 },
  ])
  assert.equal(mappedScroll(points, 'editor', 25), 100)
  assert.equal(mappedScroll(points, 'editor', 100), 240)
  assert.equal(mappedScroll(points, 'preview', 340), 175)
  assert.equal(mappedScroll(points, 'preview', 600), 200)
  assert.equal(mappedScroll(points, 'editor', -1), 0)
})
test('无标题时按比例同步，短文无滚动范围、单栏或关闭同步时停用', () => {
  assert.equal(mappedScroll(scrollAnchors([], [], { editor: 90, preview: 180 }), 'preview', 150), 75)
  assert.equal(mappedScroll(scrollAnchors([], [], { editor: 0, preview: 320 }), 'editor', 5), 0)
  assert.equal(syncEnabled('split', true), true)
  assert.equal(syncEnabled('split', false), false)
  for (const mode of ['edit', 'preview']) assert.equal(syncEnabled(mode, true), false)
})

class MemoryStore {
  records = new Map()
  limit = Infinity
  get length() {
    return this.records.size
  }
  key(i) {
    return [...this.records.keys()][i] ?? null
  }
  getItem(key) {
    return this.records.get(key) ?? null
  }
  setItem(key, value) {
    if (!this.records.has(key) && this.length >= this.limit)
      throw new DOMException('full', 'QuotaExceededError')
    this.records.set(key, value)
  }
  removeItem(key) {
    this.records.delete(key)
  }
}
const sample = (savedAt = Date.now()) => ({
  version: 1,
  savedAt,
  baseUpdatedAt: null,
  draft: { ...blankArticle, title: '未发布', content_md: '## 第一行' },
  tags: '写作，手记',
})

test('快照分隔新稿与已落库文章，内容无差异不提示，保存和丢弃立即清理', () => {
  const store = new MemoryStore()
  const snap = sample()
  assert.equal(snapshotKey(''), 'kumoma-studio-snapshot:__new__')
  for (const slug of ['', 'cloud']) {
    assert.equal(writeSnapshot(slug, snap, store), true)
    const read = readSnapshot(slug, store)
    assert.deepEqual(read, snap)
    assert.equal(snapshotDiffers(read, { ...snap.draft, tags: ['写作', '手记'] }, '写作, 手记'), false)
    assert.equal(snapshotDiffers(read, snap.draft, '技巧'), true)
    assert.equal(snapshotDiffers(read, { ...snap.draft, slug: 'other' }, snap.tags), true)
    assert.equal(snapshotDiffers(read, { ...snap.draft, content_md: 'changed' }, snap.tags), true)
    removeSnapshot(slug, store)
    assert.equal(readSnapshot(slug, store), null)
  }
})

test('七天有效期只清理过期和损坏的写作台快照，不碰其他本地偏好', () => {
  const store = new MemoryStore()
  const now = Date.now()
  store.setItem('kumoma-theme', 'dark')
  store.setItem(snapshotKey('bad'), '{')
  store.setItem(snapshotKey('invalid'), JSON.stringify({ ...sample(now), draft: {} }))
  store.setItem(snapshotKey('v2'), JSON.stringify({ ...sample(now), version: 2 }))
  writeSnapshot('expired', sample(now - snapshotTTL), store)
  writeSnapshot('good', sample(now - snapshotTTL + 1), store)
  assert.equal(snapshotTTL, 604800000)
  cleanSnapshots(store, now)
  assert.equal(store.length, 2)
  assert.equal(store.getItem('kumoma-theme'), 'dark')
  assert.equal(readSnapshot('good', store, now).savedAt, now - snapshotTTL + 1)
  assert.equal(readSnapshot('good', store, now + 2), null)
  assert.equal(store.length, 1)
})
test('存储满时先清理旧快照，存储被拦截则安全降级', () => {
  const store = new MemoryStore()
  store.limit = 3
  store.setItem('kumoma-theme', 'dark')
  writeSnapshot('recent', sample(), store)
  writeSnapshot('', sample(Date.now() - 180_000), store)
  assert.ok(writeSnapshot('current', sample(), store))
  assert.equal(readSnapshot('', store), null)
  assert.ok(readSnapshot('current', store))
  assert.ok(readSnapshot('recent', store))
  assert.equal(store.getItem('kumoma-theme'), 'dark')
  const blocked = new Proxy(
    {},
    {
      get() {
        throw new DOMException('denied', 'SecurityError')
      },
    },
  )
  assert.equal(readSnapshot('blocked', blocked), null)
  assert.equal(writeSnapshot('blocked', sample(), blocked), false)
  assert.doesNotThrow(() => cleanSnapshots(blocked))
})
test('ApiError 兼容字符串异常，结构化冲突保留完整服务端版本', async (t) => {
  const post = { ...sample().draft, updated_at: '2026-01-01T00:00:00.001Z' }
  const conflict = {
    code: 'VERSION_CONFLICT',
    server_post: post,
    server_updated_at: post.updated_at,
    message: '版本已变更',
  }
  for (const detail of ['该别名已被使用', conflict]) {
    const mock = t.mock.method(globalThis, 'fetch', async () => Response.json({ detail }, { status: 409 }))
    await assert.rejects(api('/api/studio/posts/cloud', { method: 'PUT', body: sample().draft }), (err) => {
      assert.ok(err instanceof ApiError)
      assert.equal(err.status, 409)
      assert.equal(err.message, detail.message ?? detail)
      assert.deepEqual(err.data, typeof detail === 'object' ? conflict : undefined)
      return true
    })
    mock.mock.restore()
  }
})
test('写作台含 index.html 默认收起且不修改静默偏好，简历始终静默', () => {
  for (const path of ['/studio', '/studio/', '/studio/index.html', '/studio/?new=1#top']) {
    assert.ok(isStudioPath(path))
    assert.deepEqual(audioPolicy(path, false, false), { quiet: false, compact: true, automatic: true })
    assert.deepEqual(audioPolicy(path, false, true), { quiet: false, compact: true, automatic: false })
  }
  for (const path of ['/', '/studio-x/', '/?next=/studio/', '/blog/studio/'])
    assert.equal(isStudioPath(path), false)
  assert.deepEqual(audioPolicy('/resume/', false, false), { quiet: true, compact: true, automatic: false })
})
test('工具栏事务保留选区、替换标题等级，支持多行列表和空行', () => {
  const change = formatChange('bold', '写作台', { from: 0, to: 2 })
  assert.deepEqual(change, {
    changes: { from: 0, to: 2, insert: '**写作**' },
    selection: { anchor: 2, head: 4 },
  })
  assert.equal(formatChange('inline', '笔记', { from: 0, to: 2 }).changes.insert, '`笔记`')
  assert.equal(formatChange('h3', '## 标题', { from: 4, to: 4 }).changes.insert, '### 标题')
  assert.equal(formatChange('ordered', 'a\nb\nc', { from: 0, to: 4 }).changes.insert, '1. a\n2. b')
  assert.equal(formatChange('quote', '\na', { from: 0, to: 0 }).changes.from, 0)
  assert.equal(formatChange('divider', '前言', { from: 0, to: 2 }).changes.from, 2)
  for (const key of [
    'mermaid',
    'code',
    'link',
    'table',
    'strike',
    'italic',
    'h1',
    'h2',
    'task',
    'unordered',
  ]) {
    const { changes, selection } = formatChange(key, '', { from: 0, to: 0 })
    assert.ok(changes.insert && selection.head > selection.anchor && selection.head <= changes.insert.length)
  }
})
test('冲突概览标明首个改动及两版行范围，可区分新增、删除和正文相同', () => {
  assert.deepEqual(changedLines('a\nb\nc', 'a\nx\ny\nc'), { first: 2, local: 1, server: 2 })
  assert.deepEqual(changedLines('a\nc', 'a\nb\nc'), { first: 2, local: 0, server: 1 })
  assert.deepEqual(changedLines('a\nb', 'a'), { first: 2, local: 1, server: 0 })
  assert.deepEqual(changedLines('a', 'a'), { first: 2, local: 0, server: 0 })
})

test('纯正文导入须显式选择，保留 H1、缩进和换行，不放宽严格 YAML、文件大小、编码及正文限制', async () => {
  const raw = { plainBody: true }
  const source = '---\n\n# 图片笔记\n\n    四个空格\n'
  assert.throws(() => parseMarkdown('原稿.md', source), MarkdownHeaderError)
  assert.throws(() => parseMarkdown('原稿.md', '---\ntitle: [\n---\n正文'), MarkdownHeaderError)
  const plain = parseMarkdown('原稿.md', source, raw)
  assert.equal(plain.title, '图片笔记')
  assert.equal(plain.content_md, source)
  const h1 = '# 第一行\r\n\r\n正文'
  assert.equal(parseMarkdown('原稿.md', h1, raw).content_md, h1)
  const metadata = '---\ntitle: 标题\n---\n正文'
  assert.equal(parseMarkdown('原稿.md', metadata, raw).content_md, metadata)
  assert.equal(parseMarkdown('原稿.md', metadata).content_md, '正文')
  assert.throws(() => parseMarkdown('原稿.md', '含\0空字节', raw), /UTF-8/)
  assert.throws(() => parseMarkdown('原稿.md', '云'.repeat(500001), raw), /50 万/)
  await assert.rejects(importMarkdown(new File([new Uint8Array([255])], '原稿.md'), raw), /UTF-8/)
  await assert.rejects(importMarkdown(new File(['a'.repeat(2 ** 21 + 1)], '原稿.md'), raw), /过大/)
})

test('自动保存仅对已落库且表单有效的草稿安排 3 秒 PUT，其他新稿和发布稿只安排本地快照', () => {
  for (const valid of [true, false]) {
    for (const record of [null, { slug: '', status: 'draft' }, { slug: 'hello', status: 'published' }]) {
      assert.deepEqual(autosavePlan(record, valid), { target: 'snapshot', delay: 1500 })
    }
  }
  const draft = { slug: 'hello', status: 'draft' }
  assert.deepEqual(autosavePlan(draft, false), { target: 'snapshot', delay: 1500 })
  assert.deepEqual(autosavePlan(draft, true), { target: 'server', delay: 3000 })
})

test('新稿与同篇文章的不同实例互不清理，旧修订号不能删除新修订', () => {
  const store = new MemoryStore()
  for (const slug of ['', 'cloud']) {
    const a = { ...sample(), instanceId: newDraftId(), revision: 1 }
    const b = { ...sample(), instanceId: newDraftId(), revision: 1 }
    assert.notEqual(a.instanceId, b.instanceId)
    assert.ok(writeSnapshot(slug, a, store))
    assert.ok(writeSnapshot(slug, b, store))
    assert.equal(listSnapshots(slug, store).length, 2)
    removeSnapshot(slug, store, a)
    assert.deepEqual(readSnapshot(slug, store), b)
    const next = { ...b, revision: 2, draft: { ...b.draft, title: '更新的快照' } }
    assert.ok(writeSnapshot(slug, next, store))
    removeSnapshot(slug, store, b)
    assert.deepEqual(readSnapshot(slug, store), next)
    assert.ok(writeSnapshot(slug, sample(), store))
    assert.equal(listSnapshots(slug, store).length, 2)
    cleanSnapshots(store, next.savedAt + snapshotTTL + 1000)
    assert.equal(listSnapshots(slug, store).length, 0)
  }
})

test('持续配额不足、超大单篇或替换失败，原快照必须仍可从存储读出', () => {
  for (const mode of ['all', 'target', 'limited']) {
    const store = new MemoryStore()
    const old = sample()
    writeSnapshot('', old, store)
    store.setItem(snapshotKey('bad'), '{')
    const save = store.setItem.bind(store)
    store.setItem = (key, value) => {
      if (mode === 'all' || key.startsWith(snapshotKey('next')))
        throw new DOMException('full', 'QuotaExceededError')
      save(key, value)
    }
    const next = mode === 'limited' ? { ...sample(), instanceId: newDraftId(), revision: 2 } : sample()
    assert.equal(writeSnapshot('next', next, store), false)
    assert.equal(store.getItem(snapshotKey('bad')), null)
    assert.deepEqual(readSnapshot('', store), old)
    assert.equal(readSnapshot('next', store), null)
    assert.equal(store.getItem(snapshotKey('')), JSON.stringify(old))
  }
})

test('配额耗尽后即使存储永久拒写，仍能读回每份旧稿，且不删除有效键', () => {
  const store = new MemoryStore()
  const first = sample(Date.now() - 10000)
  const second = sample(Date.now() - 5000)
  writeSnapshot('', first, store)
  writeSnapshot('redundant', second, store)
  const old = [...store.records.entries()]
  const deleted = []
  const remove = store.removeItem.bind(store)
  store.removeItem = (key) => {
    deleted.push(key)
    remove(key)
  }
  store.setItem = (key, value) => {
    if (store.getItem(key) !== value) throw new DOMException('full', 'QuotaExceededError')
  }
  assert.equal(writeSnapshot('next', sample(), store), false)
  assert.deepEqual([...store.records], old)
  assert.deepEqual(deleted, [])
  assert.deepEqual(readSnapshot('', store), first)
  assert.deepEqual(readSnapshot('redundant', store), second)
})

test('仅旧版相同内容的冗余副本允许在配额满时合并，后续更新、删除按逻辑文章区分', () => {
  const store = new MemoryStore()
  store.limit = 2
  const saved = sample(Date.now() - 5000)
  const other = sample()
  writeSnapshot('', saved, store)
  writeSnapshot('recent', other, store)
  const fresh = sample(Date.now() + 1)
  assert.ok(writeSnapshot('next', fresh, store))
  assert.deepEqual(readSnapshot('next', store), fresh)
  assert.equal(readSnapshot('', store), null)
  const change = { ...fresh, tags: '修改后' }
  assert.ok(writeSnapshot('next', change, store))
  removeSnapshot('', store)
  assert.deepEqual(readSnapshot('next', store), change)
  removeSnapshot('next', store, change)
  assert.equal(readSnapshot('next', store), null)
  assert.deepEqual(readSnapshot('recent', store), other)
})
