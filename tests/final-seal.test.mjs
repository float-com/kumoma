import test from 'node:test'
import assert from 'node:assert/strict'
import { mockGlobals, mount, text, walk } from './helpers/components.mjs'
import { unmount } from './helpers/draft-hooks.mjs'
import { fragmentText, headingAnchors } from '../src/lib/headingAnchors.ts'

const { default: SearchModal } = await import('../src/components/layout/SearchModal.tsx')
const { useFormRevision } = await import('../src/components/studio/useFormRevision.ts')

test('K06 写入回包仅能重置原会话、同一挂载且未再更改的表单', () => {
  let session = 'a'
  const events = []
  const form = mount(() => useFormRevision(session, (value) => events.push(value)))
  const original = form.draw().checkpoint()
  assert.ok(original())
  form.draw().changed()
  assert.deepEqual(events, [true])
  assert.ok(!original())
  const pending = form.draw().checkpoint()
  session = 'b'
  form.draw()
  assert.ok(!pending())
  const fresh = form.draw().checkpoint()
  assert.ok(fresh())
  unmount()
  assert.ok(!fresh())
})

test('A2 搜索延迟取索引，断网有导航，重试后合并同名稿件，重开复用成功结果', async (t) => {
  let requests = 0
  const entries = [
    { type: '博客', title: '静态旧稿', keywords: '茶', href: '/blog/tea/' },
    { type: '博客', title: '原始文章', keywords: '风', href: '/blog/wind/' },
    { type: '页面', title: '在线简历', keywords: 'resume PDF', href: '/resume/' },
  ]
  mockGlobals(t, {
    document: Object.assign(new EventTarget(), { getElementById: () => null }),
    window: new EventTarget(),
    fetch: async (path) => {
      if (path === '/api/posts') return Response.json([{ title: '在线新稿', slug: 'tea', tags: [] }])
      if (path === '/api/works' || path === '/api/assets') return Response.json({ items: [] })
      assert.equal(path, '/search-index.json')
      if (!requests++) throw new TypeError('offline')
      return Response.json(entries)
    },
  })
  const view = mount(SearchModal)
  const open = () => view.find((n) => n.props.className?.includes('search-trigger')).onClick()
  const hits = () =>
    walk(view.draw())
      .filter((n) => n.type === 'a')
      .map((n) => n.props.href)
  assert.equal(requests, 0)
  open()
  view.draw()
  await view.flush()
  assert.ok(hits().includes('/resume/'))
  assert.match(text(view.draw()), /搜索索引暂不可用/)
  view.button('重试').onClick()
  view.draw()
  await view.flush()
  assert.deepEqual(hits(), ['/blog/read/?slug=tea', '/blog/wind/', '/resume/'])
  document.dispatchEvent(new Event('astro:before-preparation'))
  view.draw()
  open()
  view.draw()
  await view.flush()
  assert.equal(requests, 2)
  assert.ok(hits().includes('/blog/wind/'))
  unmount()
})

test('K26 中文锚点、重复标题和页面保留 ID 均可区分，坏编码不打断阅读', () => {
  const ids = headingAnchors((id) => id === 'main')
  assert.equal(ids.add('第二节'), '第二节')
  assert.equal(ids.add('第二节'), '第二节-2')
  assert.equal(ids.add('第二节-2'), '第二节-2-2')
  assert.equal(ids.add('第二节'), '第二节-3')
  assert.equal(ids.add('main'), 'main-2')
  assert.equal(ids.add('图解 API！'), '图解-API')
  assert.equal(ids.resolve('#main'), 'main-2')
  assert.equal(ids.resolve('#' + encodeURIComponent('第二节-2')), '第二节-2')
  assert.equal(ids.resolve('#图解%20API！'), '图解-API')
  assert.equal(ids.resolve('#别处'), undefined)
  assert.equal(fragmentText('#%E7%'), '%E7%')
})
