import test from 'node:test'
import assert from 'node:assert/strict'
import { columnCovers } from '../src/config/columnCovers.ts'
import { defaultColumn } from '../src/lib/columns.ts'
import { mockGlobals, mount, text, walk } from './helpers/components.mjs'
import { unmount } from './helpers/draft-hooks.mjs'

const { default: ColumnDesk } = await import('../src/components/studio/ColumnDesk.tsx')
const { Field, PictureField } = await import('../src/components/studio/SettingsFields.tsx')
const preset = (id) => columnCovers.find((c) => c.id === id)

// 组件、dirty 标记、请求序列化和保存后回读均执行实际路径，仅替换网络边界。
async function desk(t, items = [], posts = []) {
  let shelf = { configured: true, items, updated_at: '2027-01-01T00:00:00Z' }
  const writes = []
  let dirty = false
  mockGlobals(t, {
    fetch: async (url, init) => {
      if (url === '/static-posts.json') return Response.json([])
      if (url === '/api/studio/posts') return Response.json(posts)
      assert.equal(url, '/api/studio/columns')
      if (init.method === 'PUT') {
        const body = JSON.parse(init.body)
        writes.push(body)
        shelf = {
          ...shelf,
          items: body.items,
          updated_at: '2027-01-02T00:00:00Z',
        }
      }
      return Response.json(shelf)
    },
  })
  t.after(unmount)
  const props = {
    section: 'columns',
    token: 'test',
    setDirty: (value) => (dirty = value),
    setSaving() {},
    setUploading() {},
  }
  const render = () => mount(() => ColumnDesk(props))
  const view = render()
  await view.flush()
  return {
    view,
    writes,
    dirty: () => dirty,
    async reload() {
      unmount()
      const fresh = render()
      await fresh.flush()
      return fresh
    },
  }
}

function add(view, name) {
  view.find((n) => n.type === Field && n.props.name === 'column_name').onChange(name)
  const button = view.button('添加')
  assert.equal(button.disabled, false)
  button.onClick()
}

async function save(view) {
  const button = view.button('保存书架')
  assert.equal(button.disabled, false)
  button.onClick()
  await view.flush()
}

const picture = (view) => view.find((n) => n.type === PictureField)
const choice = (view, id) => view.find((n) => n.props['data-cover-id'] === id)

test('F04 · 新建专栏按名称配图配色，保存提交完整书架，重新加载不重算已选图', async (t) => {
  const { view, writes, dirty, reload } = await desk(t)
  const cases = [
    ['Python', 'python'],
    ['Java', 'java'],
    ['给排水', 'engineering'],
  ]
  for (const [name, id] of cases) {
    add(view, name)
    assert.equal(picture(view).value, preset(id).src)
    assert.ok(choice(view, id)['aria-pressed'])
  }
  assert.ok(dirty())
  assert.equal(writes.length, 0)
  await save(view)
  assert.equal(dirty(), false)
  assert.deepEqual(
    writes[0].items,
    cases.map(([name, id]) => ({
      ...defaultColumn(name),
      theme: preset(id).theme,
      cover: preset(id).src,
    })),
  )
  const fresh = await reload()
  for (const [name, id] of cases) {
    fresh.find((n) => n.type === 'button' && text(n).includes(name + '预备')).onClick()
    assert.equal(picture(fresh).value, preset(id).src)
  }
  assert.equal(writes.length, 1)
})

test('F04 · 一键配图避重、保留自定义封面、跳过未公开的私稿和草稿专栏', async (t) => {
  const original = {
    ...defaultColumn('自选'),
    cover: '/images/custom.webp',
    order: 1,
  }
  const empty = {
    ...defaultColumn('Java'),
    pinned: true,
    summary: '手写导语',
    order: 2,
  }
  const { view, dirty, writes } = await desk(
    t,
    [original, empty],
    [
      {
        status: 'published',
        columns: ['天际', '星河', '给排水', 'Python'],
        updated_at: '2027-01-01',
      },
      { status: 'private', columns: ['秘密'], updated_at: '2027-01-01' },
      { status: 'draft', columns: ['草稿'], updated_at: '2027-01-01' },
    ],
  )
  view.button('为未配图专栏分配封面').onClick()
  assert.ok(view.button('为未配图专栏分配封面').disabled)
  assert.ok(dirty())
  assert.equal(writes.length, 0)
  await save(view)
  const { items } = writes[0]
  assert.equal(items.length, 6)
  assert.deepEqual(items[0], original)
  assert.deepEqual(items[1], {
    ...empty,
    cover: preset('java').src,
    theme: preset('java').theme,
  })
  assert.equal(items.find((i) => i.name === '给排水').cover, preset('engineering').src)
  assert.equal(items.find((i) => i.name === 'Python').cover, preset('python').src)
  assert.equal(new Set(items.map((i) => i.cover)).size, items.length)
  assert.ok(items.every((i) => !['秘密', '草稿'].includes(i.name)))
})

test('F04 · 批量配图先给主题留位，重复主题与无主题不抢占空闲池里的其他主题', async (t) => {
  const original = {
    ...defaultColumn('自选'),
    cover: preset('java').src + '?v=2',
  }
  const names = ['随想', 'FastAPI', 'Python', 'Java', 'JVM', '给排水']
  const { view, writes } = await desk(t, [
    original,
    ...names.map((name, order) => ({ ...defaultColumn(name), order })),
  ])
  view.button('为未配图专栏分配封面').onClick()
  await save(view)
  const { items } = writes[0]
  assert.deepEqual(items[0], original)
  assert.equal(items[2].cover, preset('python').src)
  assert.equal(items.at(-1).cover, preset('engineering').src)
  assert.equal(new Set(items.map((i) => i.cover.split('?')[0])).size, items.length)
})

test('F04 · 15 张内置图懒加载并标注推荐，手选能保留书脊色，和纸与自定义地址可切换', async (t) => {
  const { view, writes, reload } = await desk(t, [{ ...defaultColumn('Python'), theme: 'indigo' }])
  const choices = walk(view.draw()).filter((n) => n.props['data-cover-id'])
  assert.equal(choices.length, 15)
  assert.ok(choices.every((c) => walk(c).find((n) => n.type === 'img')?.props.loading === 'lazy'))
  assert.match(text(choice(view, 'python').children), /推荐/)
  assert.match(text(view.draw()), new RegExp(preset('python').scene))
  view.button('按专栏名推荐封面').onClick()
  assert.equal(picture(view).value, preset('python').src)
  assert.ok(
    view.find((n) => n.type === 'button' && n.props['data-ink'] === preset('python').theme)['aria-pressed'],
  )
  view.button('恢复默认和纸插画').onClick()
  assert.equal(picture(view).value, '')
  picture(view).onChange('/images/custom.webp')
  assert.equal(picture(view).value, '/images/custom.webp')
  view.find((n) => n.props.type === 'checkbox').onChange({ currentTarget: { checked: false } })
  choice(view, 'java').onClick()
  await save(view)
  assert.equal(writes[0].items[0].theme, preset('python').theme)
  const fresh = await reload()
  assert.ok(choice(fresh, 'java')['aria-pressed'])
  assert.equal(picture(fresh).value, preset('java').src)
  fresh.button('恢复默认和纸插画').onClick()
  await save(fresh)
  assert.equal(writes[1].items[0].cover, '')
  assert.equal(picture(await reload()).value, '')
})
