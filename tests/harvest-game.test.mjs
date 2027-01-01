import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { flagship } from '../src/config/projects.ts'

const html = readFileSync('public/demos/xiaohutao/index.html', 'utf8')
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1]

// 在无浏览器的 CI 内直接运行随站发布的游戏脚本。仅模拟 DOM、画笔和时钟。
function game(storage = new Map()) {
  const handlers = {}
  const listen = (name, fn) => {
    handlers[name] = fn
  }
  const pen = new Proxy({}, { get: (obj, key) => obj[key] ?? (() => pen) })
  const buttons = {}
  const surface = { getContext: () => pen, focus() {} }
  const env = {
    document: {
      addEventListener: listen,
      createElement: () => surface,
      querySelector: (name) => (name === 'canvas' ? surface : (buttons[name] ??= { setAttribute() {} })),
    },
    window: { addEventListener: listen },
    parent: {
      postMessage: (message) => {
        env.lastMessage = message
      },
    },
    location: { origin: 'http://localhost' },
    localStorage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v) },
    performance: { now: () => 0 },
    requestAnimationFrame(fn) {
      env.draw = fn
      return 1
    },
    handlers,
  }
  const run = (s) => runInNewContext(s, env)
  run(script)
  const key = (code) => handlers.keydown({ code, preventDefault() {} })
  const fall = (kind, hit = true) =>
    run(`
    timer = 1
    fruits = [{kind: '${kind}', x: ${hit ? 'x' : '0'}, y: ${hit ? 444 : 493}}]
    update(0.016)
  `)
  return { run, fall, key, env, buttons }
}

test('P4 · 单文件无外链、非透明舞台、外层两种入口保持四条提示', () => {
  assert.ok(Buffer.byteLength(html) < 30000)
  assert.doesNotMatch(html, /(?:src=|href=|url\()["']?https?:/)
  assert.match(html, /<output aria-live="polite">/)
  assert.ok(script.includes("getContext('2d', { alpha: false })"))
  const modal = readFileSync('src/components/works/EasterGameModal.tsx', 'utf8')
  const controls = modal.match(/controls: \[([\s\S]+?)\n  \]/)[1]
  assert.equal(flagship.controls.length, 4)
  assert.equal(controls.match(/\['/g).length, 4)
  for (const [key, meaning] of flagship.controls) assert.ok(controls.includes(`['${key}', '${meaning}']`))
  assert.match(controls, /Shift/)
})

test('P4 · 漏接仅普通果扣心，金果加分、五秒双倍、茶果回血或满血奖励，刺壳断连', () => {
  const { fall, run } = game()
  assert.equal(run('lives'), 3)
  for (const item of ['gold', 'tea', 'spike']) fall(item, false)
  assert.equal(run('lives'), 3)
  fall('nut', false)
  assert.equal(run('lives'), 2)
  fall('tea')
  assert.equal(run('lives'), 3)
  fall('tea')
  assert.equal(run('score'), 50)
  fall('gold')
  assert.equal(run('score'), 80)
  fall('nut')
  assert.equal(run('score'), 100)
  run('timer = 10; for(let i=0; i<125; i++) update(.04)')
  fall('nut')
  assert.equal(run('score'), 115)
  fall('spike')
  assert.ok(run('lives === 2 && combo === 0 && shake > 0'))
  fall('nut', false)
  fall('spike')
  assert.equal(run('lives'), 0)
})

test('P4 · 三档连击从阈值当颗生效，12 / 30 / 60 只祝贺不停机，纪录跨局保留', () => {
  const storage = new Map()
  const { run, fall, key } = game(storage)
  for (let i = 1; i <= 61; i++) {
    const before = run('score')
    fall('nut')
    assert.equal(run('score') - before, i < 5 ? 10 : i < 10 ? 15 : i < 20 ? 20 : 30)
    if ([12, 30, 60].includes(i)) assert.ok(run('banner && !paused && lives === 3'))
  }
  const total = run('score')
  assert.equal(run('caught'), 61)
  for (let i = 0; i < 3; i++) fall('nut', false)
  assert.ok(run('record && !lives && combo === 0 && maxCombo === 61'))
  key('KeyR')
  assert.ok(run('lives === 3 && !score && !caught && !maxCombo && !paused'))
  const next = game(storage)
  assert.equal(next.run('best'), total)
  assert.equal(next.run('bestCombo'), 61)
})

test('P4 · 冲刺冷却、暂停、切后台与 Esc，拒绝本地存储时可玩', () => {
  const blocked = () => {
    throw Error('denied')
  }
  const { key, run, env, fall } = game({ get: blocked, set: blocked })
  env.draw(16)
  key('ShiftLeft')
  assert.ok(run('cooldown > 1.1 && trails.length > 0'))
  run('update(.04)')
  key('ArrowDown')
  assert.ok(run('cooldown < 1.2'))
  key('Space')
  assert.ok(run('paused'))
  key('Space')
  env.document.hidden = true
  env.handlers.visibilitychange()
  assert.ok(run('paused'))
  key('Escape')
  assert.equal(env.lastMessage, 'kumoma:close-demo')
  key('KeyR')
  fall('gold')
  assert.equal(run('score'), 30)
})

test('P4 · 初次手势前不建音频上下文，静音设置可跨重载保存', () => {
  const storage = new Map()
  const first = game(storage)
  assert.ok(first.run('!audio && !muted'))
  first.buttons['#mute'].onclick()
  const second = game(storage)
  assert.ok(second.run('!audio && muted'))
  second.buttons['#mute'].onclick()
  assert.ok(game(storage).run('!muted'))
})

test('P4 · 拖动后触屏静音和暂停只响应一次，滑出按钮取消，键鼠仍可切换', () => {
  const { buttons, env, run } = game()
  const tap = (name, end = name) => {
    let prevented = false
    env.document.elementFromPoint = () => buttons[end]
    buttons[name].ontouchend({
      cancelable: true,
      touches: [],
      changedTouches: [{ clientX: 12, clientY: 18 }],
      preventDefault: () => (prevented = true),
    })
    assert.ok(prevented, '阻止随后合成的 click 再次翻转状态')
  }
  tap('#mute', '#pause')
  assert.ok(run('!muted && !paused'))
  tap('#mute')
  tap('#pause')
  assert.ok(run('muted && paused'))
  buttons['#mute'].onclick()
  buttons['#pause'].onclick()
  assert.ok(run('!muted && !paused'))
})

test('P4 · 窄屏暂停牌避开右上触控键，旋转至宽屏后回到原位', () => {
  const { env, run } = game()
  for (const width of [302, 340, 369, 407, 594, 960]) {
    env.document.querySelector('canvas').clientWidth = width
    env.handlers.resize()
    const top = run('cardTop')
    assert.ok(((top - 540 * 0.03) * width) / 960 >= 38)
    assert.ok(top + 342 < 494)
    if (width >= 594) assert.equal(top, 104)
  }
})

test('P4 · 不同难度下相邻掉落保持垂直间距，刺壳与下一颗果实都有躲避空间', () => {
  const { run } = game()
  assert.ok(
    run(`
    let safe = true, hazards = 0
    for (let i = 0; i < 6000; i++) {
      lives = 3
      update(.04)
      for (let j = 1; j < fruits.length; j++) {
        const a = fruits[j - 1], b = fruits[j]
        if (a.kind === 'spike') hazards++
        if (a.y - b.y < 130 || (a.kind === 'spike' && (b.kind === 'spike' || Math.abs(a.x - b.x) < 125))) safe = false
      }
    }
    safe && hazards > 0
  `),
  )
})
