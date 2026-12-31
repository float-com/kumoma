import test from 'node:test'
import assert from 'node:assert/strict'
import { mockGlobals, mount, text } from './helpers/components.mjs'
import { unmount } from './helpers/draft-hooks.mjs'
const { default: PaperWall } = await import('../src/components/journal/PaperWall.tsx')
const { default: Conversation } = await import('../src/components/blog/Conversation.tsx')

function setup(t, admin = false) {
  const queue = [],
    requests = [],
    storage = new Map()
  mockGlobals(t, {
    window: Object.assign(new EventTarget(), { setInterval: () => 0, confirm: () => false }),
    document: new EventTarget(),
    localStorage: { getItem: (k) => storage.get(k), setItem: (k, v) => storage.set(k, v) },
    sessionStorage: { getItem: () => admin ? 'admin-fixture' : null },
    requestAnimationFrame: () => 0,
    FormData: class {
      constructor(form) {
        this.get = (k) => form[k]
      }
    },
    fetch: async (path, options) => {
      requests.push({ path, method: options.method, headers: options.headers,
        body: options.body ? JSON.parse(options.body) : null, signal: options.signal })
      const response = queue.shift()
      return typeof response === 'function' ? response() : response
    },
  })
  return { queue, requests, storage }
}
const formEvent = (fields) => ({ preventDefault() {}, currentTarget: { ...fields, reset() {} } })
const ok = (body) => Response.json(body)
const fail = () => Response.json({}, { status: 503 })
const submit = (view, fields) => view.find((n) => n.type === 'form').onSubmit(formEvent(fields))

test('公开纸笺离页后收到回执仍保存撤回凭证，不重读或向新页面弹提示', async (t) => {
  const { queue, requests, storage } = setup(t)
  const pending = Promise.withResolvers()
  let notices = 0
  document.addEventListener('kumoma:toast', () => notices++)
  queue.push(ok([]), () => pending.promise)
  const view = mount(() => PaperWall({}))
  await view.flush()
  const sent = submit(view, { name: '云', message: '晚安' })
  unmount()
  const token = 'd'.repeat(64)
  pending.resolve(ok({ id: 15, created_at: '2026-12-25', delete_token: token }))
  await sent
  assert.notEqual(requests[1].signal?.aborted, true)
  assert.equal(JSON.parse(storage.get('kumoma-guestbook-tokens'))['15:2026-12-25'], token)
  assert.equal(requests.length, 2)
  assert.equal(notices, 0)
})

test('公开纸笺在确认空墙后才显示一张邀请，真实留言出现时撤下示例', async (t) => {
  const { queue } = setup(t)
  const first = Promise.withResolvers()
  const fresh = { id: 1, nickname: '茶', mood: '晴朗', content: '你好', created_at: '2026-12-01' }
  queue.push(() => first.promise, ok([fresh]))
  const view = mount(() => PaperWall({}))
  const read = () => text(view.draw())
  assert.match(read(), /加载中/)
  assert.doesNotMatch(read(), /公开 0|Kumo 的邀请/)
  first.resolve(ok([]))
  await view.flush()
  assert.equal(read().match(/示例 · Kumo 的邀请/g)?.length, 1)
  assert.doesNotMatch(read(), /公开 0/)
  assert.ok(view.button('公开投递纸笺'))
  document.dispatchEvent(new Event('visibilitychange'))
  await view.flush()
  assert.match(read(), /公开 1/)
  assert.doesNotMatch(read(), /Kumo 的邀请/)
})

function pendingWall(t, { embedded = true, local = false, gap = 0 } = {}) {
  t.after(unmount)
  const { queue, storage } = setup(t)
  const first = Promise.withResolvers()
  queue.push(() => first.promise)
  if (local)
    storage.set('kumoma-guestbook', JSON.stringify([
      { id: 'a', name: '风', mood: '晴朗', message: '问好', date: '2026-11-02' },
    ]))
  const page = { scrollHeight: 3200, clientHeight: 800, scrollTop: 2400 - gap }
  const moves = []
  document.scrollingElement = page
  window.getSelection = () => ''
  window.scrollTo = (options) => moves.push(options)
  const view = mount(() => PaperWall({ embedded }))
  view.draw()
  return { view, first, queue, page, moves }
}

test('R02 关于页加载时预留卡片与切换位，首次成功才展示邀请并恢复贴底', async (t) => {
  const { view, first, queue, page, moves } = pendingWall(t, { gap: 8 })
  assert.doesNotMatch(text(view.draw()), /公开 0|Kumo 的邀请/)
  assert.ok(view.find((n) => n.props.className?.includes('paper-loading')))
  assert.equal(view.button('仅在本机预览').disabled, true)
  page.scrollHeight += 118
  first.resolve(ok([]))
  await view.flush()
  assert.deepEqual(moves, [{ top: 2518, behavior: 'instant' }])
  assert.match(text(view.draw()), /Kumo 的邀请/)
  assert.ok(!view.find((n) => n.props.className?.includes('paper-loading')))
  assert.equal(view.button('仅在本机预览').disabled, false)
  view.button('仅在本机预览').onClick()
  assert.ok(view.button('切回公开留言'))
  page.scrollHeight += 200
  queue.push(ok([]))
  document.dispatchEvent(new Event('visibilitychange'))
  await view.flush()
  assert.equal(moves.length, 1)
})

test('R02 等待期间滚到底部，新留言返回后以新文档高度补偿一次', async (t) => {
  const { first, view, page, moves } = pendingWall(t, { gap: 760 })
  page.scrollTop = 2400
  window.dispatchEvent(new Event('scroll'))
  page.scrollHeight += 265
  first.resolve(ok([{ id: 1, nickname: '茶', mood: '晴朗', content: '你好', created_at: '2026-12-01' }]))
  await view.flush()
  assert.deepEqual(moves, [{ top: 2665, behavior: 'instant' }])
})

for (const why of ['上滚离开', '差 9px', '表单聚焦', '正在选字', '已有本机纸笺', '独立纸笺墙', '503 后重试']) {
  test('R02 不抢滚动位置 · ' + why, async (t) => {
    const { view, first, queue, page, moves } = pendingWall(t, {
      gap: why === '差 9px' ? 9 : 0,
      embedded: why !== '独立纸笺墙',
      local: why === '已有本机纸笺',
    })
    if (why === '上滚离开') {
      page.scrollTop -= 620
      window.dispatchEvent(new Event('scroll'))
    }
    if (why === '表单聚焦') document.activeElement = { closest: (s) => s === '.embedded-desk' }
    if (why === '正在选字') window.getSelection = () => '这段先留着'
    if (why === '已有本机纸笺' || why === '独立纸笺墙')
      assert.ok(!view.find((n) => n.props.className?.includes('paper-loading')))
    page.scrollHeight += 120
    first.resolve(why === '503 后重试' ? fail() : ok([]))
    await view.flush()
    if (why === '503 后重试') {
      page.scrollTop = page.scrollHeight - page.clientHeight
      window.dispatchEvent(new Event('scroll'))
      page.scrollHeight += 100
      queue.push(ok([]))
      await view.button('重新连接').onClick()
      await view.flush()
      assert.ok(view.button('切回公开留言'))
    }
    assert.deepEqual(moves, [])
  })
}

test('读取失败、本机内容和本地数据不可读均不误报空墙，删除最后一张后恢复邀请', async (t) => {
  const { queue, storage } = setup(t)
  queue.push(fail(), ok([]))
  const key = 'kumoma-guestbook'
  storage.set(key, JSON.stringify([{ id: 'a', name: '风', mood: '晴朗', message: '云', date: '2026-11-02' }]))
  const view = mount(() => PaperWall({ embedded: true }))
  await view.flush()
  const read = () => text(view.draw())
  assert.match(read(), /读取失败/)
  assert.doesNotMatch(read(), /公开 0|Kumo 的邀请/)
  await view.button('重新连接').onClick()
  await view.flush()
  assert.match(read(), /仅本机可见 1/)
  assert.doesNotMatch(read(), /读取失败|Kumo 的邀请/)
  view.find((n) => n.props.paper?.id === 'a').remove()
  assert.match(read(), /示例 · Kumo 的邀请/)
  storage.set(key, 'invalid')
  window.dispatchEvent(Object.assign(new Event('storage'), { key }))
  assert.match(read(), /无法读取本机/)
  assert.doesNotMatch(read(), /Kumo 的邀请/)
})

for (const [label, Component, fields] of [
  ['纸笺', PaperWall, { name: '风', message: '你好' }],
  ['评论', Conversation, { nickname: '茶', content: '你好' }],
]) {
  test(label + '同一帧连交两次只发一次，失败后可重试', async (t) => {
    const { queue, requests } = setup(t)
    const pending = Promise.withResolvers()
    queue.push(ok([]), () => pending.promise, ok({ id: 1 }), ok([]))
    const view = mount(() => Component({ slug: 'a', initialLikes: 0 }))
    await view.flush()
    const post = view.find((n) => n.type === 'form').onSubmit
    const first = post(formEvent(fields))
    const second = post(formEvent(fields))
    assert.equal(view.find((n) => n.type === 'fieldset').disabled, true)
    pending.resolve(Response.json({ detail: '稍后重试' }, { status: 429 }))
    await Promise.all([first, second])
    assert.equal(view.find((n) => n.type === 'fieldset').disabled, false)
    assert.match(text(view.draw()), /稍后重试/)
    assert.equal(requests.filter((r) => r.body).length, 1)
    await submit(view, fields)
    assert.equal(requests.filter((r) => r.body).length, 2)
  })
  test(label + '提交中断和 5xx 均明确提示先核实结果，不自动重投', async (t) => {
    for (const error of [fail(), () => Promise.reject(new TypeError('offline'))]) {
      const { queue, requests } = setup(t)
      queue.push(ok([]), error, ok([]))
      const view = mount(() => Component({ slug: 'a', initialLikes: 0 }))
      await view.flush()
      await submit(view, fields)
      await view.flush()
      assert.match(text(view.draw()), /无法确认刚才是否已提交成功.*先刷新确认/)
      assert.equal(requests.filter((r) => r.body).length, 1)
    }
  })
}

test('连点赞仅发一次，切文同时中止旧评论请求，不重置新表单或发送过期通知', async (t) => {
  const { queue, requests } = setup(t)
  const comment = Promise.withResolvers()
  const like = Promise.withResolvers()
  const props = { slug: 'first', initialLikes: 1 }
  queue.push(
    ok([]),
    () => comment.promise,
    () => like.promise,
    ok([]),
  )
  const receipts = []
  document.addEventListener('kumoma:toast', (e) => receipts.push(e.detail))
  const view = mount(() => Conversation(props))
  await view.flush()
  let resets = 0
  const sent = submit(view, { nickname: '云', content: '一行', reset: () => resets++ })
  const click = view.find((n) => n.props.className === 'like-btn cut').onClick
  const start = click()
  const repeated = click()
  props.slug = 'new'
  view.draw()
  comment.resolve(ok({ id: 1 }))
  like.resolve(ok({ likes: 23 }))
  await Promise.all([sent, start, repeated])
  assert.equal(requests.filter((r) => r.path.endsWith('/like')).length, 1)
  assert.equal(requests[1].signal.aborted, true)
  assert.equal(receipts.length, 0)
  assert.equal(resets, 0)
  await view.flush()
  assert.equal(view.button('发表评论').disabled, false)
})

for (const embedded of [false, true])
  test((embedded ? '嵌入纸笺' : '独立纸笺') + '离线自动降级，重连与取消确认均不公开草稿', async (t) => {
    const { queue, requests, storage } = setup(t)
    queue.push(fail(), ok([]), ok([]))
    const view = mount(() => PaperWall({ embedded }))
    await view.flush()
    assert.ok(view.button('保存本地纸笺'))
    view.find((n) => n.type === 'textarea').onChange({ currentTarget: { value: '私密文字' } })
    await view.button('重新连接').onClick()
    await view.flush()
    assert.ok(view.button('保存本地纸笺'))
    view.button('切回公开留言').onClick()
    assert.ok(view.button('保存本地纸笺'))
    await submit(view, { name: '访客', message: '第一行\n🍂' })
    assert.equal(JSON.parse(storage.get('kumoma-guestbook'))[0].message, '第一行\n🍂')
    view.button('切回公开留言').onClick()
    assert.ok(view.button('公开投递纸笺'))
    view.button('仅在本机预览').onClick()
    document.dispatchEvent(new Event('visibilitychange'))
    await view.flush()
    assert.ok(view.button('保存本地纸笺'))
    assert.ok(requests.every((r) => !r.body))
  })
test('公开纸笺 96 与评论 600 的输入边界保留换行和补充平面表情', async (t) => {
  const { queue, requests } = setup(t)
  for (const [Component, limit, field] of [
    [PaperWall, 96, 'message'],
    [Conversation, 600, 'content'],
  ]) {
    queue.push(ok([]), ok({ id: 1 }), ok([]))
    const view = mount(() => Component({ slug: 'demo', initialLikes: 0 }))
    await view.flush()
    const textarea = view.find((n) => n.type === 'textarea')
    assert.equal(textarea.maxLength, limit)
    const value = '茶'.repeat(limit - 3) + '\n🍁'
    assert.equal(value.length, limit)
    await submit(view, { name: '云', nickname: '云', [field]: value })
    assert.equal(requests.filter((r) => r.body).at(-1).body.content, value)
  }
})
test('评论先到时点赞仍在读取，不误报离线，换文章或初始值时丢弃过期结果', async (t) => {
  const { queue } = setup(t)
  const old = Promise.withResolvers()
  const props = { slug: 'one' }
  queue.push(ok([]), () => old.promise, ok([]))
  const view = mount(() => Conversation(props))
  assert.doesNotMatch(text(await view.flush()), /离线/)
  props.slug = 'two'
  props.initialLikes = 8
  view.draw()
  await view.flush()
  old.resolve(ok({ likes: 999 }))
  assert.match(text(await view.flush()), /点赞 8/)
  props.initialLikes = 21
  view.draw()
  assert.match(text(await view.flush()), /点赞 21/)
})
test('点赞与评论的失败和重试互相独立', async (t) => {
  const { queue, requests } = setup(t)
  queue.push(ok([]), fail(), ok({ likes: 2 }))
  const view = mount(() => Conversation({ slug: 'demo' }))
  assert.match(text(await view.flush()), /点赞暂时离线/)
  assert.ok(view.button('发表评论'))
  view.button('重试').onClick()
  await view.flush()
  assert.match(text(await view.flush()), /点赞 2/)
  assert.equal(requests.filter((r) => r.path.endsWith('/comments')).length, 1)
})

test('静态文章恢复已赞，先撤回再点赞沿用同一访客，失败不改计数', async (t) => {
  const { queue, requests } = setup(t)
  queue.push(ok([]), ok({ likes: 5, liked: true }), fail(),
    ok({ likes: 4, liked: false }), ok({ likes: 5, liked: true }))
  const view = mount(() => Conversation({ slug: 'tea' }))
  const button = () => view.find((n) => n.props.className === 'like-btn cut')
  assert.match(text(await view.flush()), /已赞 5/)
  assert.equal(button()['aria-pressed'], true)
  await button().onClick()
  assert.match(text(view.draw()), /已赞 5/)
  await button().onClick()
  assert.equal(button()['aria-pressed'], false)
  assert.match(text(view.draw()), /点赞 4/)
  await button().onClick()
  assert.equal(button()['aria-pressed'], true)
  assert.deepEqual(requests.slice(2).map((r) => r.method), ['DELETE', 'DELETE', 'POST'])
  assert.equal(requests[0].headers.has('X-Like-Visitor'), false)
  const ids = requests.slice(1).map((r) => r.headers.get('X-Like-Visitor'))
  assert.match(ids[0], /^[a-f0-9]{32}$/)
  assert.equal(new Set(ids).size, 1)
})

for (const paper of [false, true]) {
  test((paper ? '公开纸笺' : '文章评论') + '仅本人持有凭证，确认后撤回，清除本机记录', async (t) => {
    const { queue, requests, storage } = setup(t)
    const key = paper ? 'kumoma-guestbook-tokens' : 'kumoma-comment-tokens'
    const row = { id: 22, created_at: '2026-12-24', nickname: '风', mood: '晴朗', content: '手记' }
    const token = 'a'.repeat(64)
    const other = { ...row, id: 21, nickname: '茶' }
    queue.push(ok([other]), ok({ ...row, delete_token: token }), ok([row, other]),
      new Response(null, { status: 204 }), ok([other]))
    const view = mount(() => paper ? PaperWall({}) : Conversation({ slug: 'tea', initialLikes: 0 }))
    const remove = () => paper
      ? view.find((n) => n.props.paper?.public && n.props.remove)?.remove
      : view.find((n) => n.props.className === 'withdraw-reply')?.onClick
    await view.flush()
    assert.equal(remove(), undefined)
    await submit(view, { nickname: '风', content: '手记', name: '风', message: '手记' })
    await view.flush()
    assert.equal(JSON.parse(storage.get(key))['22:2026-12-24'], token)
    remove()()
    assert.equal(requests.length, 3)
    window.confirm = () => true
    remove()()
    await view.flush()
    assert.equal(requests[3].method, 'DELETE')
    assert.equal(requests[3].path, paper ? '/api/guestbook/22' : '/api/posts/tea/comments/22')
    assert.equal(requests[3].headers.get('X-Delete-Token'), token)
    assert.ok(requests.every((r, i) => r.headers.has('X-Delete-Token') === (i === 3)))
    assert.deepEqual(JSON.parse(storage.get(key)), {})
    assert.equal(remove(), undefined)
  })
}

test('管理员会话有效时可前台删除他人的评论，失效会话静默隐藏按钮', async (t) => {
  for (const active of [true, false]) {
    const { queue, requests } = setup(t, true)
    const row = { id: 8, nickname: '山', content: '听风', created_at: '2026-12-24' }
    queue.push(ok([row]), active ? ok({ role: 'admin' }) : Response.json({}, { status: 401 }),
      new Response(null, { status: 204 }), ok([]))
    const view = mount(() => Conversation({ slug: 'tea', initialLikes: 0 }))
    await view.flush()
    await view.flush()
    const remove = view.find((n) => n.props.className === 'withdraw-reply')
    assert.equal(!!remove, active)
    assert.equal(requests[1].path, '/api/auth/me')
    if (!active) continue
    window.confirm = () => true
    remove.onClick()
    await view.flush()
    assert.equal(requests[2].path, '/api/studio/comments/8?expected_created_at=2026-12-24')
    assert.equal(requests[2].headers.get('Authorization'), 'Bearer admin-fixture')
    assert.equal(requests[2].headers.get('X-Delete-Token'), null)
  }
})

test('跨标签同步本人撤回凭证，按创建时间防止旧编号误判，每类最多留 100 份', async (t) => {
  const { queue, storage } = setup(t)
  const key = 'kumoma-comment-tokens'
  const token = 'c'.repeat(64)
  const row = { id: 101, nickname: '叶子', content: '早安', created_at: '新版' }
  const before = Object.fromEntries(Array.from({ length: 100 }, (_, i) => [i + 1 + ':旧版', token]))
  storage.set(key, JSON.stringify(before))
  queue.push(ok([]), ok({ ...row, delete_token: token }), ok([row]))
  const view = mount(() => Conversation({ slug: 'tea', initialLikes: 0 }))
  const canRemove = () => !!view.find((n) => n.props.className === 'withdraw-reply')
  await view.flush()
  await submit(view, { nickname: row.nickname, content: row.content })
  await view.flush()
  const saved = JSON.parse(storage.get(key))
  assert.equal(Object.keys(saved).length, 100)
  assert.equal(saved['1:旧版'], undefined)
  assert.equal(saved['101:新版'], token)
  assert.ok(canRemove())
  for (const [id, visible] of [['101:旧版', false], ['101:新版', true]]) {
    storage.set(key, JSON.stringify({ [id]: token }))
    window.dispatchEvent(Object.assign(new Event('storage'), { key }))
    assert.equal(canRemove(), visible)
  }
})

test('本机配额用尽时保留本页全部新凭证，网络失败后仍可重试撤回', async (t) => {
  const { queue, requests } = setup(t)
  localStorage.setItem = () => { throw new Error('quota') }
  window.confirm = () => true
  const first = { id: 1, nickname: '风', content: '正文', created_at: '1' }
  const second = { ...first, id: 2, nickname: '云', created_at: '2' }
  const token = 'a'.repeat(64)
  queue.push(ok([]), ok({ ...first, delete_token: token }), ok([first]),
    ok({ ...second, delete_token: 'b'.repeat(64) }), ok([second, first]), fail(),
    new Response(null, { status: 204 }), ok([second]))
  const view = mount(() => Conversation({ slug: 'tea', initialLikes: 0 }))
  const remove = (name) => view.find((n) => n.props['aria-label'] === '删除' + name + '的评论')?.onClick
  await view.flush()
  for (const row of [first, second]) {
    await submit(view, row)
    await view.flush()
  }
  for (let i = 0; i < 2; i++) {
    assert.ok(remove('云'))
    remove('风')()
    await view.flush()
    assert.equal(requests[5 + i].headers.get('X-Delete-Token'), token)
  }
  assert.equal(remove('风'), undefined)
  assert.ok(remove('云'))
})
