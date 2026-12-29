import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { mount, walk, text } from './helpers/components.mjs'
import { unmount } from './helpers/draft-hooks.mjs'
import { audioDock } from '../src/lib/audioPolicy.ts'
import { homeWorks } from '../src/lib/showcase.ts'
import { projects } from '../src/config/projects.ts'

const { default: ArticleLibrary } = await import('../src/components/studio/ArticleLibrary.tsx')
const { default: CatalogDesk } = await import('../src/components/studio/CatalogDesk.tsx')
const { default: AssetLightbox } = await import('../src/components/assets/AssetLightbox.tsx')
const source = (file) => readFileSync(new URL('../src/' + file, import.meta.url), 'utf8')
const byLabel = (view, name) => view.find((n) => n.props['aria-label'] === name)
const input = (value) => ({ target: { value } })

test('QA-04 胶囊在展开与收起状态均用固定右侧基准，避开退出与刷新按钮', () => {
  const area = { left: 20, right: 824, top: 86, bottom: 372 }
  const right = { left: 736, right: 810, top: 316, bottom: 338 }
  const strip = { ...right, left: 32 }
  const logout = { left: 760, right: 810, top: 116, bottom: 142 }
  for (const panel of [{ width: 347, height: 54 }, { width: 54, height: 54 }]) {
    assert.deepEqual(audioDock([logout], panel, area), { folded: false, lift: 0 })
    assert.equal(audioDock([right], panel, area).lift, 64)
    const raised = audioDock([strip, logout], panel, area)
    assert.equal(raised.folded, panel.width > panel.height)
    assert.equal(area.bottom - raised.lift, strip.top - 8)
    assert.ok(area.bottom - raised.lift - panel.height > logout.bottom)
    assert.deepEqual(audioDock([logout, strip], panel, area), raised)
  }
  const file = source('components/layout/AudioCapsule.tsx')
  for (const selector of ['main form', 'main .section-head a', 'main .section-head button',
    '.copy-val', '.feed-copy', '[data-copy-post-link]', '[data-copy-resume]', '.code-tools',
    '.stats-header button', '.chart-period', '.recent-activity button', '.stats-rankings ol', '.dashboard-backup button',
    '.game-info .actions', '.moderation .section-head', '.footer > a']) assert.ok(file.includes(selector))
})

test('U1 只碰到抽屉时原地收折，退出缓冲 24px，小圆钮冲突再逐层向上避让', () => {
  const area = { left: 20, right: 1260, top: 86, bottom: 702 }
  const panel = { width: 335, height: 54 }
  const copy = { left: 955, right: 1110, top: 666, bottom: 700 }
  const folded = audioDock([copy], panel, area)
  assert.deepEqual(folded, { folded: true, lift: 0 })
  const near = { ...copy, top: 603, bottom: 627 }
  assert.deepEqual(audioDock([near], panel, area, folded), folded)
  assert.deepEqual(audioDock([{ ...near, bottom: 615 }], panel, area, folded), { folded: false, lift: 0 })
  const stack = [{...copy, right: 1245}, {left: 1210, right: 1244, top: 594, bottom: 632}]
  const lifted = audioDock(stack, panel, area, folded)
  assert.deepEqual(lifted, { folded: true, lift: 116 })
  assert.deepEqual(audioDock(stack, panel, area, lifted), lifted)
  const css = source('styles/audio.css')
  assert.doesNotMatch(css, /data-dock|dock-offset/)
  assert.match(css, /translateY\(calc\(-1 \* var\(--dock-lift\)/)
  assert.match(source('components/layout/AudioCapsule.tsx'), /closest\('\.ginkgo-stage'\)/)
})

test('QA-06 横屏弹窗只在打开时使用弹性布局，舞台可收缩，操作区不收缩且至少 36px', () => {
  const css = source('styles/global.css')
  assert.match(css, /:is\(\.console-modal, \.lightbox\)\[open\][^{]*\{[^}]*display: flex;[^}]*max-height: calc\(100dvh - 16px\)/)
  assert.match(css, /:is\(\.modal-title, \.controls, \.light-foot, audio\)\s*\{[^}]*flex: 0 0 auto/)
  assert.match(css, /\.console-modal iframe,\s*\.lightbox \.light-image\s*\{[^}]*flex: 1 1 auto;[^}]*min-height: 0/)
  const landscape = css.slice(css.indexOf('@media (max-height: 460px)'))
  assert.match(landscape, /:is\(\.icon-button, \.music-shortcut, \.btn\)\s*\{[^}]*min-width: 36px;[^}]*min-height: 36px/)
  assert.match(css, /\.console-modal iframe\s*\{[^}]*aspect-ratio: 16\s*\/\s*9/)
  assert.match(css, /\.light-image\s*\{[^}]*object-fit: contain/)
})

test('QA-06 横屏播放键与原生播放器使用同一音轨，暂停、播完和图片浏览状态正确', (t) => {
  t.after(unmount)
  const asset = { name: '风', image: '/images/wind.webp', file: '/audio/wind.m4a', license: '免费下载' }
  const view = mount(() => AssetLightbox({ asset, close() {} }))
  const audio = view.find((node) => node.type === 'audio')
  assert.equal(audio.src, asset.file)
  assert.equal(audio.controls, true)
  const events = []
  audio.ref.current = {
    paused: true,
    async play() { this.paused = false; events.push('play'); audio.onPlay() },
    pause() { this.paused = true; events.push('pause'); audio.onPause() },
  }
  assert.equal(view.button('播放音频')['data-music-control'], '')
  view.button('播放音频').onClick()
  view.button('暂停音频').onClick()
  view.button('播放音频').onClick()
  audio.onEnded()
  assert.ok(view.button('播放音频'))
  assert.deepEqual(events, ['play', 'pause', 'play'])
  asset.file = '/images/wind.webp'
  assert.equal(view.button('播放音频'), undefined)
  assert.equal(view.find((node) => node.type === 'audio'), undefined)
})

test('QA-07 243 篇全文库按 30 篇加载，展开、筛选、清空、直达末项不受分批限制', (t) => {
  t.after(unmount)
  const entries = Array.from({ length: 243 }, (_, i) => ({
    id: i, slug: 'entry-' + i, title: '手记 ' + i, updated_at: '2026-01-01T00:00:00Z',
    columns: i === 242 ? ['随笔', '竞赛'] : ['随笔'], status: i ? 'published' : 'private',
  }))
  let opened
  const view = mount(() => ArticleLibrary({ model: { entries }, open: (slug) => { opened = slug } }))
  const rows = () => walk(view.draw()).filter((n) => n.props.className === 'entry-title')
  assert.equal(rows().length, 30)
  view.button('加载更多（剩余 213 篇）').onClick()
  assert.equal(rows().length, 60)
  view.button('展开全部').onClick()
  assert.equal(rows().length, 243)
  byLabel(view, '搜索文章').onChange(input('entry-242'))
  assert.equal(rows().length, 1)
  rows()[0].props.onClick()
  assert.equal(opened, 'entry-242')
  byLabel(view, '搜索文章').onChange(input(''))
  assert.equal(rows().length, 30)
  view.button('展开全部').onClick()
  byLabel(view, '筛选专栏').onChange(input('竞赛'))
  assert.equal(rows().length, 1)
  byLabel(view, '筛选专栏').onChange(input(''))
  assert.equal(rows().length, 30)
  view.button('展开全部').onClick()
  view.find((n) => n.type === 'button' && text(n).startsWith('已发布')).onClick()
  assert.equal(rows().length, 30)
})

test('QA-07 200 项素材筛选后编辑及排序仍作用于全表，分批展示使用原索引', (t) => {
  t.after(unmount)
  let editor = null
  const items = Array.from({ length: 200 }, (_, i) => ({
    name: '素材 ' + i, id: 'img-' + i, image: '/images/sample.png', category: i === 199 ? '音频' : '原画',
  }))
  let value = { items, hidden_static_ids: [] }
  const view = mount(() => CatalogDesk({
    value, editor, open: (i) => { editor = i }, edit: (next) => { value = next },
  }))
  const rows = () => walk(view.draw()).filter((n) => n.type?.name === 'RowTools')
  assert.equal(rows().length, 24)
  view.button('加载更多（剩余 176 项）').onClick()
  assert.equal(rows().length, 48)
  view.button('展开全部').onClick()
  assert.equal(rows().length, 200)
  byLabel(view, '筛选素材分类').onChange(input('音频'))
  assert.equal(rows().length, 1)
  byLabel(view, '筛选素材分类').onChange(input(''))
  assert.equal(rows().length, 24)
  byLabel(view, '搜索素材').onChange(input('img-199'))
  assert.equal(rows()[0].props.index, 199)
  assert.equal(rows()[0].props.moveDisabled, true)
  rows()[0].props.move(-1)
  assert.deepEqual(value.items, items)
  byLabel(view, '搜索素材').onChange(input(''))
  view.button('展开全部').onClick()
  rows()[199].props.move(-1)
  assert.equal(value.items[198].id, 'img-199')
  assert.equal(value.items[199].id, 'img-198')
  assert.deepEqual(value.items.slice(0, 198), items.slice(0, 198))
  byLabel(view, '搜索素材').onChange(input('img-199'))
  view.button('编辑').onClick()
  assert.equal(editor, 198)
  const panel = view.find((node) => node.type?.name === 'AssetEditor')
  assert.equal(panel.data.items.length, 200)
})

test('QA-08 两个作品推荐位互斥，自动、历史重复、仅有一项和空集合都有安全回退', (t) => {
  t.after(unmount)
  const first = { name: '茶', slug: 'tea', cover: '/images/tea.webp', kind: 'ai' }
  const next = { ...first, slug: 'cloud', name: '云' }
  const allHidden = projects.map((item) => item.slug)
  const value = { items: [first, next], featured_slug: first.slug, secondary_slug: next.slug,
    hidden_static_slugs: allHidden }
  const view = mount(() => CatalogDesk({ value, editor: null }))
  for (const [field, slug] of [['featured_slug', 'cloud'], ['secondary_slug', 'tea']]) {
    const select = view.find((n) => n.props.name === field)
    const option = walk(select.children).find((n) => n.props.value === slug)
    assert.equal(option.props.disabled, true)
    assert.match(text(option), /已选/)
  }
  const duplicate = homeWorks({ ...value, secondary_slug: 'tea' })
  assert.equal(duplicate.main.slug, 'tea')
  assert.equal(duplicate.secondary.slug, 'cloud')
  const auto = homeWorks({ ...value, items: [], featured_slug: '', secondary_slug: 'xiaohutao', hidden_static_slugs: [] })
  assert.notEqual(auto.main.slug, auto.secondary.slug)
  assert.equal(homeWorks({ ...value, items: [first], secondary_slug: 'tea' }).secondary, undefined)
  assert.equal(homeWorks({ ...value, items: [] }).main, undefined)
})
