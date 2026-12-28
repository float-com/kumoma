import test from 'node:test'
import assert from 'node:assert/strict'
import { mockGlobals, mount, text } from './helpers/components.mjs'
const { default: PaperWall } = await import('../src/components/journal/PaperWall.tsx')
const { default: Conversation } = await import('../src/components/blog/Conversation.tsx')

function setup(t) {
  const queue = [],
    requests = [],
    storage = new Map()
  mockGlobals(t, {
    window: Object.assign(new EventTarget(), { setInterval: () => 0, confirm: () => false }),
    document: new EventTarget(),
    localStorage: { getItem: (k) => storage.get(k), setItem: (k, v) => storage.set(k, v) },
    requestAnimationFrame: () => 0,
    FormData: class {
      constructor(form) {
        this.get = (k) => form[k]
      }
    },
    fetch: async (path, options) => {
      requests.push({ path, body: options.body ? JSON.parse(options.body) : null, signal: options.signal })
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
