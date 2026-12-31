import assert from 'node:assert/strict'
import test from 'node:test'
import { mockGlobals, mount, text } from './helpers/components.mjs'
import { unmount } from './helpers/draft-hooks.mjs'
import { readBookmark } from '../src/lib/bookmark.ts'

const { default: Contents } = await import('../src/components/blog/Contents.tsx')
const items = [{ id: 'first', text: '第一章' }, { id: 'next', text: '下一章', sub: true }]
const article = { slug: 'reading-mode', title: '宽屏阅读' }

function reader(t, width, online = false) {
  const slot = { nodeType: 1 }
  const wide = new EventTarget()
  const desktop = Object.assign(new EventTarget(), { matches: width >= 941 })
  const large = Object.assign(new EventTarget(), { matches: width >= 1600 })
  const compact = Object.assign(new EventTarget(), { matches: !desktop.matches })
  const trace = []
  const data = new Map()
  t.after(unmount)
  mockGlobals(t, {
    window: Object.assign(new EventTarget(), {
      scrollY: 250,
      innerHeight: 800,
      scrollTo({ top }) {
        trace.push('scroll')
        this.scrollY = top
      },
    }),
    document: Object.assign(new EventTarget(), {
      documentElement: { dataset: { particles: 'off' }, scrollHeight: 3000 },
      querySelector: (s) => s === '[data-toc-slot]' ? slot : s === '[data-wide-reading]' ? wide : null,
      getElementById: (id) => ({
        getBoundingClientRect: () => ({ top: (id === 'first' ? 200 : 1200) - window.scrollY }),
      }),
    }),
    matchMedia: (q) => q.includes('1600px') ? large : q === '(min-width: 941px)' ? desktop : compact,
    location: { hash: '' },
    history: { replaceState: (_, __, hash) => (location.hash = hash) },
    localStorage: {
      getItem: (key) => data.get(key) ?? null,
      setItem: (key, value) => data.set(key, value),
      removeItem: (key) => data.delete(key),
    },
  })
  const view = mount(() => Contents({ items, online, article }))
  const toggle = () => view.draw().props.children.find((child) => child?.containerInfo === slot)?.children
  const click = () => toggle().props.onClick({
    currentTarget: { focus: (options) => assert.equal(options.preventScroll, true) },
  })
  function resize(px) {
    for (const [media, matches] of [[desktop, px >= 941], [large, px >= 1600], [compact, px <= 940]]) {
      if (media.matches === matches) continue
      media.matches = matches
      media.dispatchEvent(new Event('change'))
    }
  }
  return { view, trace, wide, resize, toggle, click, drawer: () => view.find((n) => n.props.variant === 'toc-drawer') }
}

for (const online of [false, true]) {
  test((online ? '在线' : '静态') + '宽屏目录开关保持阅读位置，跳章先关窗再定位，书签与高亮一致', (t) => {
    const { view, toggle, click, drawer, trace } = reader(t, 1280, online)
    assert.equal(text(toggle()), '目录')
    click()
    assert.equal(toggle().props['aria-expanded'], true)
    drawer().close()
    assert.equal(drawer(), undefined)
    assert.equal(window.scrollY, 250)
    click()
    view.find((n) => n.props.href === '#next').onClick({
      currentTarget: { closest: () => ({ close: () => trace.push('close') }) },
    })
    assert.deepEqual(trace, ['close', 'scroll'])
    assert.equal(drawer(), undefined)
    assert.equal(location.hash, '#next')
    click()
    assert.equal(view.find((n) => n.props['aria-current'] === 'location').href, '#next')
    view.button('夹入书签').onClick()
    assert.equal(readBookmark().href, online ? '/blog/read/?slug=reading-mode#next' : '/blog/reading-mode/#next')
  })
}

test('宽屏目录在 940 / 941 / 1599 / 1600 切换时回收抽屉，侧栏可单独收展', (t) => {
  const { view, wide, toggle, click, drawer, resize } = reader(t, 390)
  assert.equal(toggle(), undefined)
  assert.ok(view.find((n) => n.type === 'details'))
  resize(941)
  click()
  resize(1599)
  assert.ok(drawer())
  resize(1600)
  assert.equal(drawer(), undefined)
  assert.equal(text(toggle()), '收起目录')
  assert.equal(view.draw().props['data-sidebar'], true)
  click()
  assert.equal(text(toggle()), '展开目录')
  assert.equal(view.draw().props['data-sidebar'], false)
  click()
  assert.equal(view.draw().props['data-sidebar'], true)
  resize(1440)
  assert.equal(drawer(), undefined)
  click()
  wide.dispatchEvent(new Event('click'))
  assert.equal(drawer(), undefined)
  click()
  resize(940)
  assert.equal(drawer(), undefined)
  assert.equal(toggle(), undefined)
})
