import test from 'node:test'
import assert from 'node:assert/strict'
import { mockGlobals, mount, text, walk } from './helpers/components.mjs'
import { blankArticle } from '../src/lib/studioSnapshots.ts'
import { presets } from '../src/lib/api.ts'
import { parseMarkdown } from '../src/lib/importMarkdown.ts'
import { mergeTerms, publicationTerms, termIssue } from '../src/components/studio/publicationTerms.ts'

const { default: StylePicker } = await import('../src/components/studio/StylePicker.tsx')
const { default: TermPicker } = await import('../src/components/studio/TermPicker.tsx')
const { default: PublishDialog } = await import('../src/components/studio/PublishDialog.tsx')
const { default: EditorWorkspace } = await import('../src/components/studio/EditorWorkspace.tsx')
const { PublishComplete, VisibilityChange } = await import('../src/components/studio/PublishOutcome.tsx')
const { default: VersionDialog } = await import('../src/components/studio/VersionDialog.tsx')

const post = {
  ...blankArticle,
  title: '纸上的风',
  slug: '秋天',
  status: 'published',
  columns: ['摄影', '手记'],
  content_md: '第一章',
}

test('旧 night 文章原键导入，两种尺寸的版式选择器都显示典藏书笺和书卷说明', () => {
  const input = parseMarkdown('风.md', '---\nstyle_preset: night\n---\n原文')
  assert.equal(input.style_preset, 'night')
  assert.equal(presets.night, '典藏书笺')
  for (const compact of [false, true]) {
    const chosen = []
    const picker = mount(() =>
      StylePicker({ compact, value: input.style_preset, onChange: (k) => chosen.push(k) }),
    )
    const buttons = walk(picker.draw())
      .filter((n) => n.type === 'button')
      .map((n) => n.props)
    assert.deepEqual(
      buttons.map((b) => b['data-style']),
      ['paper', 'night', 'hud', 'journal'],
    )
    const active = buttons.filter((b) => b['aria-pressed'])
    assert.equal(active.length, 1)
    assert.equal(active[0]['aria-label'], '典藏书笺')
    assert.equal(active[0].title, '书卷双框，典雅长文')
    for (const button of buttons) button.onClick()
    assert.deepEqual(chosen, Object.keys(presets))
  }
})

test('全站词库按 slug 去重，保留预备置顶、主次专栏、草稿和私密词，单篇不重复计数', () => {
  const data = publicationTerms(
    [
      {
        slug: 'old',
        status: 'published',
        columns: ['图形', '算法', ' 图形 '],
        tags: ['Java', 'java', ' JAVA '],
      },
      { slug: 'private', status: 'private', columns: ['图形', '内部'], tags: ['jAvA', '随笔'] },
      { slug: 'draft', status: 'draft', category: '算法', tags: ['Java'] },
      { slug: 'none', columns: ['', '未分类', ' '], tags: ['', '  '] },
    ],
    [
      { slug: 'old', category: '过时分类', tags: ['已经覆盖'] },
      { slug: 'archive', category: '算法', tags: ['静态'] },
    ],
    [
      { name: '预备', pinned: true },
      { name: '图形', pinned: true },
      { name: '未分类', pinned: true },
      { name: '待写', pinned: false },
    ],
  )
  assert.deepEqual(
    data.columns.map((o) => [o.name, o.count]),
    [
      ['图形', 2],
      ['预备', 0],
      ['算法', 3],
      ['内部', 1],
      ['待写', 0],
    ],
  )
  assert.deepEqual(
    data.tags.map((o) => [o.name, o.count]),
    [
      ['Java', 3],
      ['静态', 1],
      ['随笔', 1],
    ],
  )
})

test('空站才补少量推荐词，已有预备专栏和真实词库不混入默认词', () => {
  const empty = publicationTerms([], [], [])
  assert.ok(empty.columns.length && empty.tags.length)
  assert.ok([...empty.columns, ...empty.tags].every((o) => o.count === 0))
  assert.deepEqual(
    publicationTerms([], [], [{ name: '新方向', pinned: true }]).columns.map((o) => o.name),
    ['新方向'],
  )
  assert.deepEqual(publicationTerms([{ slug: 'a', columns: ['问答'] }], [], []).tags, [])
})

test('逗号和顿号批量去重，沿用站内标签大小写，保持专栏原顺序与 Unicode 长度校验', () => {
  assert.deepEqual(mergeTerms('tags', ['C++'], 'JAVA，java,Java、Rust、Rust', [{ name: 'Java' }]), [
    'C++',
    'Java',
    'Rust',
  ])
  assert.deepEqual(mergeTerms('columns', ['摄影'], ' 随笔，摄影、未分类，札记 ', []), [
    '摄影',
    '随笔',
    '札记',
  ])
  for (const [kind, max] of [
    ['tags', 18],
    ['columns', 8],
  ]) {
    const names = Array.from({ length: max }, (_, i) => String(i))
    assert.equal(termIssue(kind, names), '')
    assert.match(termIssue(kind, [...names, '再一个']), new RegExp(String(max)))
    assert.equal(termIssue(kind, ['𠮷'.repeat(32)]), '')
    assert.match(termIssue(kind, ['市'.repeat(33)]), /32/)
  }
})

function picker(name = 'tags', initial = []) {
  const props = {
    name,
    selection: { values: initial, input: '' },
    open: false,
    options: [
      { name: 'Java', count: 5 },
      { name: 'JavaScript', count: 2 },
      { name: 'Python', count: 1 },
    ],
    onChange(next) {
      props.selection = next
    },
    setOpen(open) {
      props.open = open
    },
  }
  const tree = mount(() => TermPicker(props))
  const field = () => tree.find((n) => n.props.role === 'combobox')
  const type = (value) => field().onChange({ target: { value } })
  const key = (s, isComposing = false) => {
    const e = {
      key: s,
      nativeEvent: { isComposing },
      preventDefault() {
        this.prevented = true
      },
      stopPropagation() {
        this.stopped = true
      },
    }
    field().onKeyDown(e)
    return e
  }
  const options = () => walk(tree.draw()).filter((n) => n.props.role === 'option')
  return { props, tree, field, type, key, options }
}

test('开窗刷新一次管理摘要，合并远端书架和静态清单，公共请求不带凭证', async (t) => {
  const requests = []
  const source = {
    '/api/columns': { items: [{ name: '置顶', pinned: true }] },
    '/static-posts.json': [{ slug: 'static', columns: ['甲'], tags: ['CSS'] }],
    '/api/works': { items: [] },
  }
  mockGlobals(t, {
    document: new EventTarget(),
    fetch(path, { headers }) {
      requests.push([path, headers.has('Authorization')])
      return Response.json(source[path])
    },
  })
  let refreshes = 0
  const model = {
    draft: post,
    tags: '',
    entries: [{ ...post, status: 'private', tags: ['JS'] }],
    reload() {
      refreshes++
    },
  }
  const ui = mount(() => PublishDialog({ model, token: 'fixture', setDialogDirty() {} }))
  await ui.flush()
  const options = (name) => ui.find((n) => n.props.name === name).options.map((o) => o.name)
  assert.deepEqual(options('columns'), ['置顶', '甲', '摄影', '手记'])
  assert.deepEqual(options('tags'), ['CSS', 'JS'])
  assert.equal(refreshes, 1)
  assert.deepEqual(requests.map(([path]) => path).sort(), Object.keys(source).sort())
  assert.ok(requests.every(([, authorized]) => !authorized))
})

test('标签实时过滤、勾选与取消不关窗，同名异大小写不出现新建，点叉只移除对应项', () => {
  const { type, props, options, field, tree } = picker()
  field().onFocus()
  assert.equal(options().length, 3)
  type('JAVA')
  assert.deepEqual(options().map(text), ['#Java · 5', '#JavaScript · 2'])
  options()[0].props.onClick()
  assert.deepEqual(props.selection.values, ['Java'])
  assert.equal(field()['aria-expanded'], true)
  assert.equal(options()[0].props['aria-selected'], true)
  options()[0].props.onClick()
  assert.deepEqual(props.selection.values, [])
  type('云中')
  assert.match(text(options()[0]), /新建标签「云中」/)
  options()[0].props.onClick()
  type('java，JAVA、Python,')
  tree.find((n) => n.props['aria-label'] === '移除标签云中').onClick()
  assert.deepEqual(props.selection.values, ['Java', 'Python'])
})

test('上下键环选，Enter 仅操作候选，输入法组字不截断，Esc 与 Tab 都先收起词库', () => {
  const { props, key, field, type } = picker('columns')
  field().onFocus()
  key('ArrowUp')
  assert.equal(field()['aria-activedescendant'], 'publish-columns-2')
  key('ArrowDown')
  assert.equal(key('Enter').prevented, true)
  assert.deepEqual(props.selection.values, ['Java'])
  field().onCompositionStart()
  type('银杏，')
  key('Enter', true)
  assert.deepEqual(props.selection, { values: ['Java'], input: '银杏，' })
  field().onCompositionEnd({ currentTarget: { value: '银杏，' } })
  assert.deepEqual(props.selection.values, ['Java', '银杏'])
  assert.equal(key('Escape').stopped, true)
  assert.equal(props.open, false)
  field().onClick()
  assert.equal(key('Tab').prevented, undefined)
  assert.equal(props.open, false)
})

test('达到 8 / 18 上限后仍可取消已选词，超限粘贴保留原文并提示', () => {
  for (const [kind, max] of [
    ['columns', 8],
    ['tags', 18],
  ]) {
    const initial = ['Java', ...Array.from({ length: max - 1 }, (_, i) => String(i))]
    const { type, props, tree, options, field } = picker(kind, initial)
    field().onClick()
    assert.ok(options()[1].props.disabled)
    assert.equal(options()[0].props.disabled, false)
    assert.match(text(tree.draw()), /已选满/)
    type('过量，文字')
    assert.equal(props.selection.input, '过量，文字')
    assert.match(text(tree.draw()), /最多填写/)
    type('')
    options()[0].props.onClick()
    assert.equal(props.selection.values.length, max - 1)
    assert.ok(!options()[1].props.disabled)
  }
})

function settings(t, step = 'settings') {
  mockGlobals(t, {
    document: new EventTarget(),
    confirm: () => assert.fail('不允许浏览器原生确认框'),
    fetch: async (path) => Response.json(path === '/api/columns' ? { items: [] } : []),
  })
  const writes = []
  const model = {
    draft: post,
    tags: 'Java',
    entries: [{ ...post, tags: ['Java'] }],
    published: true,
    setMessage(value) {
      model.message = value
    },
    async save(...args) {
      writes.push(args)
      return model.success
    },
  }
  const props = {
    model,
    step,
    closed: false,
    close() {
      props.closed = true
    },
    setDialogDirty(v) {
      props.dirty = v
    },
    complete(updated) {
      props.step = updated ? 'updated' : 'saved'
    },
  }
  const ui = mount(() => PublishDialog(props))
  const confirm = () => ui.find((n) => n.type === VisibilityChange)
  return { props, model, writes, ui, confirm }
}

test('发布设置保留未提交信息，Esc 依次收起选择器、退回确认前的设置，不写库', (t) => {
  const { ui, props, confirm, writes } = settings(t)
  const terms = () => ui.find((n) => n.props.name === 'tags')
  terms().setOpen(true)
  ui.draw().props.close()
  assert.equal(terms().open, false)
  const summary = () => ui.find((n) => n.props.name === 'summary')
  summary().onChange({ target: { value: '新摘要' } })
  ui.button('设为仅自己可见').onClick()
  assert.equal(confirm().status, 'private')
  assert.ok(props.dirty)
  ui.draw().props.close()
  assert.equal(confirm(), undefined)
  assert.equal(props.closed, false)
  assert.equal(summary().value, '新摘要')
  assert.equal(writes.length, 0)
})

test('下线只有确认后可写，失败仍是表单且保持脏状态，明确重试成功才进入回执', async (t) => {
  const { ui, props, model, writes, confirm } = settings(t)
  const tags = () => ui.find((n) => n.props.name === 'tags')
  tags().onChange({ values: ['Java', '新词'], input: '' })
  ui.button('转为草稿').onClick()
  assert.equal(writes.length, 0)
  confirm().confirm()
  await ui.flush()
  assert.equal(writes[0][0], 'draft')
  assert.equal(writes[0][3], true)
  assert.equal(props.step, 'settings')
  assert.equal(props.dirty, true)
  assert.equal(confirm(), undefined)
  assert.deepEqual(tags().selection.values, ['Java', '新词'])
  model.success = true
  ui.button('转为草稿').onClick()
  confirm().confirm()
  await ui.flush()
  assert.equal(writes.length, 2)
  assert.deepEqual(writes[0], writes[1])
  assert.ok(ui.find((n) => n.type === PublishComplete))
  assert.equal(props.dirty, false)
})

test('不把半截检索词保存成新标签，未用分隔符的完整词仍可直接保存', (t) => {
  const { ui, model, writes } = settings(t)
  const tags = ui.find((n) => n.props.name === 'tags')
  tags.onChange({ values: [], input: 'jav' })
  ui.button('确认更新').onClick()
  assert.match(model.message, /搜索词/)
  assert.equal(writes.length, 0)
  tags.onChange({ values: [], input: 'JAVA' })
  ui.button('确认更新').onClick()
  assert.equal(writes[0][2].tags, 'Java')
})

test('编辑器底栏下线按钮打开同款确认界面，普通草稿仍直接保存', (t) => {
  mockGlobals(t, {
    document: new EventTarget(),
    matchMedia: () => Object.assign(new EventTarget(), { matches: false }),
  })
  const calls = []
  const model = {
    draft: post,
    original: post.slug,
    titleLength: 4,
    choices: [],
    epoch: 1,
    published: true,
    save: (s) => calls.push('save:' + s),
  }
  const ui = mount(() =>
    EditorWorkspace({ model, active: true, initialView: 'edit', publish: (s) => calls.push('open:' + s) }),
  )
  ui.button('转为草稿').onClick()
  model.draft = { ...post, status: 'draft' }
  model.published = false
  ui.button('保存草稿').onClick()
  assert.deepEqual(calls, ['open:draft', 'save:draft'])
})

test('版本冲突覆盖公开文章前仍需确认下线，取消回到对照且不覆盖', async () => {
  const calls = []
  const ui = mount(() =>
    VersionDialog({
      server: post,
      local: { ...post, status: 'private' },
      intent: 'private',
      overwrite: async (confirmed) => calls.push(confirmed),
    }),
  )
  const challenge = () => ui.find((n) => n.type === VisibilityChange)
  ui.button('确认覆盖为仅自己可见').onClick()
  assert.equal(challenge().overwrite, true)
  ui.draw().props.close()
  assert.deepEqual(calls, [])
  ui.button('确认覆盖为仅自己可见').onClick()
  challenge().confirm()
  await ui.flush()
  assert.deepEqual(calls, [true])
})

test('四种结果只给合适的阅读与复制入口，预览保留当前会话，草稿只展示将来网址', (t) => {
  mockGlobals(t, { window: { location: { origin: 'https://example.invalid' } } })
  for (const [status, updated, heading] of [
    ['published', false, '文章已公开发布'],
    ['published', true, '文章已更新发布'],
    ['private', true, '已设为仅自己可见'],
    ['draft', true, '已保存为草稿'],
  ]) {
    const actions = []
    const ui = mount(() =>
      PublishComplete({
        post: { ...post, status },
        updated,
        library: () => actions.push('back'),
        edit: () => actions.push('edit'),
      }),
    )
    const path =
      '/blog/read/?slug=' + encodeURIComponent(post.slug) + (status === 'private' ? '&preview=studio' : '')
    assert.ok(text(ui.draw()).includes(heading))
    assert.ok(text(ui.draw()).includes(post.title))
    assert.ok(text(ui.draw()).includes('摄影 · 手记'))
    const address = text(ui.find((n) => n.type === 'code').children)
    assert.ok(address.includes(post.slug))
    assert.equal(new URL(address).href, 'https://example.invalid' + path)
    const link = ui.find((n) => n.type === 'a')
    assert.equal(link?.href, status === 'draft' ? undefined : path)
    assert.equal(link?.target, status === 'published' ? '_blank' : undefined)
    assert.equal(!!ui.button('复制文章链接'), status === 'published')
    ui.button('返回文章库').onClick()
    ui.button('继续编辑').onClick()
    assert.deepEqual(actions, ['back', 'edit'])
  }
})
