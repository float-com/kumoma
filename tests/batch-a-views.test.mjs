import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'
import { mockGlobals, mount, text, walk } from './helpers/components.mjs'
import { unmount } from './helpers/draft-hooks.mjs'

// 首次加载配置时即锁定个人站模式，保持其他文件的默认示例站测试不变。
const previous = process.env.PUBLIC_KUMOMA_MODE
process.env.PUBLIC_KUMOMA_MODE = 'personal'
const { defaultResume } = await import('../src/lib/showcase.ts')
if (previous === undefined) delete process.env.PUBLIC_KUMOMA_MODE
else process.env.PUBLIC_KUMOMA_MODE = previous
const { default: RemoteNotice } = await import('../src/components/layout/RemoteNotice.tsx')
const { default: HomeShowcase } = await import('../src/components/bento/HomeShowcase.tsx')
const { default: WorkFilterGrid } = await import('../src/components/works/WorkFilterGrid.tsx')
const { default: AssetGallery } = await import('../src/components/assets/AssetGallery.tsx')
const { default: NoteFeed, LatestNote } = await import('../src/components/journal/NoteFeed.tsx')
const { default: JournalList } = await import('../src/components/blog/JournalList.tsx')
const router = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'astro:transitions/client')
      return { shortCircuit: true, url: 'data:text/javascript,export async function navigate(){}' }
    return next(specifier, context)
  },
})
const { default: BlogFilter } = await import('../src/components/blog/BlogFilter.tsx')
router.deregister()
const { AboutHonors } = await import('../src/components/bento/Honors.tsx')
const { default: ResumeLive } = await import('../src/components/ResumeLive.tsx')
const { default: SettingsDesk } = await import('../src/components/studio/SettingsDesk.tsx')
const { default: ResumeDesk } = await import('../src/components/studio/ResumeDesk.tsx')
const { default: CatalogDesk } = await import('../src/components/studio/CatalogDesk.tsx')

const empty = {
  '/api/works': { items: [], featured_slug: '', secondary_slug: '', hidden_static_slugs: [] },
  '/api/assets': { items: [], hidden_static_ids: [] },
  '/api/notes': [],
  '/api/posts': [],
  '/api/columns': { items: [] },
  '/api/resume': { configured: false },
}

function browser(t, fetch) {
  t.after(unmount)
  const window = Object.assign(new EventTarget(), { setInterval })
  mockGlobals(t, {
    fetch,
    window,
    document: new EventTarget(),
    location: { hash: '' },
    addEventListener: window.addEventListener.bind(window),
    removeEventListener: window.removeEventListener.bind(window),
  })
}

for (const [name, render, labels] of [
  ['首页', () => HomeShowcase({ brand: 'KUMOMA' }), ['精选作品', '推荐作品', '素材画廊']],
  ['作品集', WorkFilterGrid, ['作品集']],
  ['素材库', AssetGallery, ['素材库']],
  ['碎碎念', NoteFeed, ['碎碎念']],
  ['首页动态', LatestNote, ['碎碎念']],
  ['首页文章', () => JournalList({ posts: [] }), ['博客档案']],
  ['博客列表', () => BlogFilter({ posts: [] }), ['公开文章']],
  ['关于', AboutHonors, ['竞赛与荣誉']],
  ['简历', ResumeLive, ['在线简历']],
]) {
  test('F01 个人站' + name + '区分加载、503 重试与空态，全程不展示示例', async (t) => {
    let offline = true
    browser(t, async (path) => offline ? new Response(null, { status: 503 }) : Response.json(empty[path]))
    const view = mount(render)
    function check(state) {
      const tree = view.draw()
      assert.doesNotMatch(text(tree), /示例大学|示例资料|茶笺手账|秋日拾果记|静态文章仍可阅读|没有匹配的文章/)
      assert.equal(walk(tree).some((n) => n.props.href === '/files/resume.pdf'), false)
      const notices = walk(tree).filter((n) => n.type === RemoteNotice)
      assert.deepEqual(notices.map((n) => n.props.label), labels)
      for (const { props } of notices) {
        const notice = RemoteNotice(props)
        assert.equal(notice.props['data-content-state'], state)
        const retry = walk(notice).find((n) => n.type === 'button')
        assert.equal(!!retry, state === 'offline')
        // 两个推荐位共享一次重试。
        if (retry && props.label !== '推荐作品') retry.props.onClick()
      }
    }
    check('loading')
    await view.flush()
    offline = false
    check('offline')
    check('loading')
    await view.flush()
    check('empty')
  })
}

test('F01 个人站简历只显示在线资料，打印独立于 PDF 上传与移除', async (t) => {
  const profile = { ...defaultResume(), configured: true, name: '林秋', education: [{ school: '东山学院' }] }
  browser(t, async (path) => Response.json(path === '/api/resume' ? profile : empty[path]))
  const view = mount(ResumeLive)
  const download = () => view.find((n) => n.props['data-download-resume'] !== undefined)
  assert.match(text(await view.flush()), /林秋.*东山学院/)
  assert.ok(view.button('打印简历'))
  assert.equal(download(), undefined)
  for (const url of ['/uploads/me.pdf', '']) {
    profile.pdf_url = url
    document.dispatchEvent(new Event('visibilitychange'))
    await view.flush()
    assert.equal(download()?.href, url || undefined)
    assert.ok(view.button('打印简历'))
  }
})

test('个人站跨源 PDF 使用原生链接，站内绝对链接仍走保存流程', async (t) => {
  const profile = { ...defaultResume(), configured: true, name: '云岚', pdf_url: 'https://cdn.test/cv.pdf' }
  browser(t, async (p) => Response.json(p === '/api/resume' ? profile : empty[p]))
  location.origin = 'https://site.test'
  const v = mount(ResumeLive)
  const link = () => v.find((n) => n.props['data-download-resume'] !== undefined)
  await v.flush()
  assert.equal(link().target, '_blank')
  assert.equal(link().onClick, undefined)
  assert.equal(link().download, undefined)
  assert.match(link().rel, /noopener/)
  assert.match(text(v.draw()), /打开.*下载 PDF/)
  profile.pdf_url = 'https://site.test/uploads/cv.pdf'
  document.dispatchEvent(new Event('visibilitychange'))
  await v.flush()
  assert.equal(link().target, undefined)
  assert.equal(link().download, '云岚-简历.pdf')
  assert.equal(typeof link().onClick, 'function')
})

test('个人站简历后台刷新 503 保留已读资料，重试明确下架后立即清空', async (t) => {
  let state = 'ok'
  browser(t, async (p) => {
    if (p !== '/api/resume' || state === 'gone') return Response.json(empty[p])
    return state === 'ok' ? Response.json({ ...defaultResume(), configured: true, name: '林秋' })
      : new Response(null, { status: 503 })
  })
  const v = mount(ResumeLive)
  assert.match(text(await v.flush()), /林秋/)
  state = 'offline'
  document.dispatchEvent(new Event('visibilitychange'))
  const cached = text(await v.flush())
  assert.match(cached, /林秋/)
  assert.doesNotMatch(cached, /示例/)
  state = 'gone'
  await v.button('重新读取').onClick()
  const emptyView = await v.flush()
  assert.doesNotMatch(text(emptyView), /林秋|示例/)
  assert.ok(walk(emptyView).some((n) => n.type === RemoteNotice))
})

test('个人站简历收到明确撤回响应后，下一次读取或离线不能再显示旧资料', async (t) => {
  const delayed = Promise.withResolvers()
  let count = 0
  browser(t, async (p) => {
    if (p !== '/api/resume') return Response.json(empty[p])
    if (++count === 1) return Response.json({ ...defaultResume(), configured: true, name: '已撤回的名字' })
    return count === 2 ? new Response(null, { status: 404 }) : delayed.promise
  })
  const view = mount(ResumeLive)
  assert.match(text(await view.flush()), /已撤回的名字/)
  document.dispatchEvent(new Event('visibilitychange'))
  assert.doesNotMatch(text(await view.flush()), /已撤回的名字/)
  document.dispatchEvent(new Event('visibilitychange'))
  assert.doesNotMatch(text(view.draw()), /已撤回的名字/)
  delayed.resolve(new Response(null, { status: 503 }))
  assert.doesNotMatch(text(await view.flush()), /已撤回的名字/)
})

test('个人站 Kumo 与档案柜共享一次请求，加载、空库、离线和重试后最新文章原位切换', async (t) => {
  const { default: Dialogue } = await import('../src/components/bento/AvgDialogueBox.tsx')
  let calls = 0
  const response = Promise.withResolvers()
  browser(t, async () => {
    if (++calls === 1) return response.promise
    return Response.json([{ title: '午后的风', slug: 'wind', status: 'published', published_at: '2026-12-01',
      tags: [], columns: [], related_projects: [], word_count: 3 }])
  })
  document.documentElement = { dataset: { particles: 'off', theme: 'light' } }
  mockGlobals(t, { MutationObserver: class { observe() {} disconnect() {} } })
  const v = mount(() => [Dialogue(), JournalList({ posts: [] })])
  v.button('问问 Kumo').onClick()
  v.button('最近写了什么').onClick()
  assert.match(text(v.draw()), /翻翻.*手记/)
  response.resolve(new Response(null, { status: 503 }))
  await v.flush()
  assert.ok(v.button('收起'))
  assert.match(text(v.draw()), /暂时.*手记/)
  assert.ok(v.find((n) => n.props.href === '/blog/'))
  assert.equal(calls, 1)
  const remote = v.find((n) => n.type === RemoteNotice).remote
  await remote.reload()
  await v.flush()
  assert.match(text(v.draw()), /午后的风/)
  assert.ok(v.find((n) => n.props.href === '/blog/read/?slug=wind'))
  remote.setData([])
  await v.flush()
  assert.match(text(v.draw()), /第一篇手记/)
  assert.ok(v.button('收起'))
  assert.equal(calls, 2)
})

test('F01 个人站简历清空经确认与版本校验，回到无示例的空白表单', async (t) => {
  const version = '2026-01-10T10:00:00Z'
  let confirmation, body
  browser(t, async (path, init) => {
    if (path === '/api/resume')
      return Response.json({ ...defaultResume(), configured: true, updated_at: version, name: '林秋' })
    body = JSON.parse(init.body)
    return Response.json({ configured: false, updated_at: '2026-01-11T10:00:00Z' })
  })
  mockGlobals(t, { confirm: (message) => (confirmation = message, true) })
  const noop = () => {}
  const view = mount(() => SettingsDesk({
    section: 'resume', token: 'test', setDirty: noop, setSaving: noop, setUploading: noop,
  }))
  const fields = () => view.find((n) => n.type === ResumeDesk).value
  await view.flush()
  assert.equal(fields().name, '林秋')
  view.button('清空在线简历').onClick()
  await view.flush()
  assert.match(confirmation, /清空在线简历/)
  assert.deepEqual(body, { reset: true, expected_updated_at: version })
  assert.equal(fields().name, '')
  assert.deepEqual(fields().education, [])
  assert.doesNotMatch(text(view.draw()), /示例/)
})

test('F01 个人站作品和素材管理保留新增操作，隐藏内置示例及其推荐位选项', () => {
  for (const [path, label] of [['/api/works', '作品'], ['/api/assets', '素材']]) {
    const view = mount(() => CatalogDesk({ value: empty[path], editor: null }))
    assert.ok(view.button('新增' + label))
    assert.doesNotMatch(text(view.draw()), /示例|秋日拾果记|茶笺手账/)
    assert.equal(view.find((n) => n.type === 'option' && n.props.value), undefined)
    unmount()
  }
})
