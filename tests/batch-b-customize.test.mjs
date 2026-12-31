import test from 'node:test'
import assert from 'node:assert/strict'
import { mockGlobals, mount, text, walk } from './helpers/components.mjs'
import { unmount } from './helpers/draft-hooks.mjs'

const { default: Studio } = await import('../src/components/studio/Studio.tsx')
const { default: Dashboard } = await import('../src/components/studio/Dashboard.tsx')

async function studio(t, confirm = () => assert.fail('没有离开未保存面板时不应询问')) {
  const settings = new Map()
  t.after(unmount)
  mockGlobals(t, {
    window: new EventTarget(),
    document: new EventTarget(),
    location: new URL('http://127.0.0.1/studio/'),
    history: { state: { index: 1 } },
    localStorage: {
      getItem: (key) => settings.get(key),
      setItem: (key, value) => settings.set(key, value),
    },
    sessionStorage: { getItem: () => 'test-session' },
    fetch: async () => Response.json({}),
    confirm,
  })
  const view = mount(Studio)
  assert.equal(view.find((n) => n.props.className === 'desk-customize'), undefined)
  await view.flush()
  return view
}

test('F05 站点装修六个管理入口直达对应分区，查看效果在新标签打开首页', async (t) => {
  const view = await studio(t)
  for (const [label, main, sub] of [
    ['首页推荐作品', '作品与素材', '作品集管理'],
    ['管理素材画廊', '作品与素材', '素材库管理'],
    ['更新在线简历', '在线简历'],
    ['更换专栏封面', '文章管理', '专栏书架'],
    ['修改当前近况', '看板 & 备份'],
    ['管理图床文件', '互动与图床', '图床管理'],
  ]) {
    view.button(label).onClick()
    assert.equal(view.button(main)['aria-pressed'], true)
    if (sub) assert.equal(view.button(sub)['aria-pressed'], true)
    assert.equal(view.button(label)['aria-current'], 'location')
  }
  const preview = view.find((n) => n.type === 'a' && text(n) === '查看站点效果 ↗')
  assert.equal(preview.href, '/')
  assert.equal(preview.target, '_blank')
  assert.equal(preview.rel, 'noopener')
})

test('F05 原分区不卸载，取消跳转仍受保护，跨主子标签只确认一次，保存中不可离开', async (t) => {
  const prompts = []
  let accept = false
  const view = await studio(t, (message) => {
    prompts.push(message)
    return accept
  })
  const settings = () => view.find((n) => n.props.section)
  view.button('首页推荐作品').onClick()
  settings().setDirty(true)
  view.button('首页推荐作品').onClick()
  assert.equal(prompts.length, 0)
  view.button('管理素材画廊').onClick()
  assert.equal(settings().section, 'works')
  assert.match(prompts[0], /作品集尚未保存/)
  accept = true
  view.button('更换专栏封面').onClick()
  assert.equal(prompts.length, 2)
  assert.equal(prompts[1], prompts[0])
  assert.equal(settings().section, 'columns')
  settings().setSaving(true)
  assert.equal(view.button('管理图床文件').disabled, true)
  view.button('管理图床文件').onClick()
  assert.equal(settings().section, 'columns')
  assert.equal(prompts.length, 2)
})

test('F05 文章草稿在跨层切换中保留，返回后仍有离开提示', async (t) => {
  const prompts = []
  const view = await studio(t, (message) => prompts.push(message))
  const editor = () => view.find((n) => n.props.setDialogDirty)
  editor().setDirty(true)
  view.button('管理图床文件').onClick()
  assert.equal(editor().active, false)
  assert.equal(editor().dirty, true)
  view.button('文章管理').onClick()
  assert.equal(editor().active, true)
  assert.equal(editor().dirty, true)
  view.button('更换专栏封面').onClick()
  assert.equal(prompts.length, 2)
  assert.ok(prompts.every((message) => message.includes('保留')))
})

test('F05 收起偏好跨重载保留，禁用本地存储后仍可切换', async (t) => {
  const view = await studio(t)
  const toggle = (v) => v.find((n) => n.props.className === 'customize-toggle')
  assert.equal(toggle(view)['aria-expanded'], true)
  toggle(view).onClick()
  unmount()
  const again = mount(Studio)
  await again.flush()
  assert.equal(toggle(again)['aria-expanded'], false)
  assert.equal(again.find((n) => n.props.id === 'customize-actions').hidden, true)
  localStorage.setItem = () => { throw new Error('denied') }
  toggle(again).onClick()
  assert.equal(toggle(again)['aria-expanded'], true)
})

test('F05 等补给站数据到达才聚焦，同一面板可重新定位，普通看板入口和保存后不重复定位', async (t) => {
  const view = await studio(t)
  const dashboard = () => view.find((n) => n.props.openDiscussion)
  view.button('看板 & 备份').onClick()
  assert.equal(dashboard().focusRequest, 0)
  view.button('修改当前近况').onClick()
  const start = dashboard()
  view.button('修改当前近况').onClick()
  const again = dashboard()
  assert.ok(start.focusRequest > 0 && again.focusRequest > start.focusRequest)
  view.button('在线简历').onClick()
  view.button('看板 & 备份').onClick()
  assert.equal(dashboard().focusRequest, 0)
  unmount()

  mockGlobals(t, {
    FormData: class { get() { return '1' } },
    BroadcastChannel: undefined,
    fetch: async (_, init) => Response.json({ focus: init.method === 'PUT' ? '已更新' : '原始' }),
  })
  const events = []
  const now = walk(Dashboard(start)).find((n) => n.type?.name === 'NowEditor')
  let props = start
  const form = mount(() => now.type(props))
  form.draw().props.ref.current = {
    scrollIntoView: () => events.push('scroll'),
    querySelector: () => ({ focus: () => events.push('focus') }),
  }
  assert.deepEqual(events, [])
  await form.flush()
  await form.find((n) => n.type === 'form').onSubmit({ preventDefault() {} })
  assert.equal(form.find((n) => n.props.name === 'focus').defaultValue, '已更新')
  assert.deepEqual(events, ['scroll', 'focus'])
  props = again
  form.draw()
  assert.deepEqual(events, ['scroll', 'focus', 'scroll', 'focus'])
})
