import test from 'node:test'
import assert from 'node:assert/strict'
import { projects, flagship, fullstack } from '../src/config/projects.ts'
import { resume } from '../src/config/resume.ts'
import { localVideo, playableVideo, bilibiliPlayer } from '../src/lib/video.ts'
import {
  defaultResume,
  mergeWorks,
  mergeAssets,
  homeWorks,
  workUrl,
  workCategory,
  workTitle,
  resumeTools,
  certificateImage,
} from '../src/lib/showcase.ts'

test('在线演示支持本地双目录、HTTPS 直链与签名查询，兼容原始静态路径', () => {
  for (const url of [
    '/videos/夏至.webm',
    '/uploads/202601/ab.mp4',
    '/videos/片段.MP4?t=1',
    'https://media.example.org/a/b.webm?query=abc#t=10',
  ])
    assert.equal(playableVideo(url), url)
  assert.equal(localVideo('/demos/my game.mp4'), '/demos/my game.mp4')
  assert.ok(bilibiliPlayer('BV1Example').includes('autoplay=0'))
})
test('拒绝伪扩展名、越界、空白、协议相对链接、Unicode 转义错误和含凭据的演示地址', () => {
  for (const url of [
    '',
    undefined,
    'blob:example.mp4',
    'javascript:alert(1)',
    'http://example.com/a.mp4',
    '//e.com/a.mp4',
    '/foo/a.mp4',
    '/videos/../a.mp4',
    '/uploads/%2e%2e/a.mp4',
    '/videos/ab .mp4',
    'https://example.org/a.mp4\n',
    'https://x:y@example.com/test.mp4',
    'https://@example.org/file.webm',
    'https://example.com/1%09.webm',
    'https://example.com/bad%FF.mp4',
    'https://example.com/page?x=.mp4',
    '/videos/x.svg',
    'https://host/a.mp4?x=%0a',
  ])
    assert.equal(playableVideo(url), undefined, url)
})
const online = { slug: 'tea-ai', kind: 'ai', name: '相册', subtitle: '标签检索', kind_label: '' }
const list = { items: [online], hidden_static_slugs: [], featured_slug: '', secondary_slug: '' }
test('静态兜底保留内置试玩，在线同名覆盖时不继承试玩地址或凭据', () => {
  const initial = mergeWorks()
  assert.deepEqual(
    initial.map((x) => x.slug),
    projects.map((x) => x.slug),
  )
  assert.equal(homeWorks().main.playable.play, flagship.play)
  assert.equal(homeWorks().secondary.slug, fullstack.slug)
  const replacement = { ...online, slug: flagship.slug }
  const merged = mergeWorks({ ...list, items: [replacement], hidden_static_slugs: [flagship.slug] })
  assert.equal(merged.length, projects.length)
  assert.equal(merged[0].href, workUrl(flagship.slug))
  assert.equal(merged[0].playable, undefined)
  assert.equal(workTitle(merged[0]), '相册')
  assert.equal(workCategory(online), 'AI 应用')
  assert.equal(workCategory({ ...online, kind: 'custom', kind_label: '手作' }), '手作')
})
test('主推和次推遵从独立顺序与隐藏名单，空集合无陈旧示例', () => {
  const s = homeWorks({ ...list, featured_slug: 'tea-ai', secondary_slug: 'ink-porter' })
  assert.equal(s.main.href, '/works/view/?slug=tea-ai')
  assert.equal(s.secondary.href, '/works/ink-porter/')
  const auto = homeWorks({ ...list, hidden_static_slugs: [flagship.slug, fullstack.slug] })
  assert.equal(auto.main.slug, online.slug)
  assert.notEqual(auto.secondary.slug, fullstack.slug)
  assert.notEqual(auto.secondary.slug, auto.main.slug)
  assert.equal(
    homeWorks({ ...list, items: [], hidden_static_slugs: projects.map((x) => x.slug) }).main,
    undefined,
  )
  assert.equal(workUrl('云隙'), '/works/view/?slug=' + encodeURIComponent('云隙'))
})
test('在线素材按后台顺序置顶，覆盖同 ID、隐藏示例和分类变化互不干扰', () => {
  const sample = [
    { id: 'a', name: '旧图' },
    { id: 'b', name: '静态示例' },
    { id: 'c', name: '保留' },
  ]
  const items = [
    { id: 'sound', name: '钟声', file: '/uploads/b.ogg', category: '音频' },
    { id: 'a', name: '新图', category: '设计稿' },
  ]
  assert.deepEqual(
    mergeAssets({ items, hidden_static_ids: ['a', 'b'] }, sample).map((x) => x.name),
    ['钟声', '新图', '保留'],
  )
  assert.equal(mergeAssets(undefined, sample).length, 3)
  assert.equal(sample[0].name, '旧图')
})
test('简历保存与打印始终可用，在线 PDF 优先，证书入口按已保存字段独立启用', () => {
  assert.deepEqual(resumeTools('', ''), { download: '/files/resume.pdf', sample: true, print: '打印简历' })
  assert.equal(resumeTools('', '/files/static.pdf').download, '/files/static.pdf')
  const pdf = '/uploads/202601/test.pdf'
  assert.deepEqual(resumeTools(pdf, '/files/static.pdf'), { download: pdf, sample: false, print: '打印简历' })
  assert.equal(certificateImage(resume.awards[0]), undefined)
  assert.equal(certificateImage({ certificate_image: '' }), undefined)
  assert.equal(certificateImage({ certificate_image: '/uploads/cert.webp' }), '/uploads/cert.webp')
})
test('默认简历转为可编辑深副本，保留项目链接但不污染静态资料', () => {
  const data = defaultResume()
  assert.equal(data.sample, false)
  assert.equal(data.experiences[0].source_url, resume.experiences[0].sourceUrl)
  assert.equal(data.experiences[1].project_slug, resume.experiences[1].projectSlug)
  data.skill_groups[0].skills[0].name = '独立'
  assert.notEqual(data.skill_groups[0].skills[0].name, resume.skillGroups[0].skills[0].name)
})
