import test from 'node:test'
import assert from 'node:assert/strict'
import { readUrl, validSlug } from '../src/lib/articles.ts'
import { importMarkdown, parseMarkdown } from '../src/lib/importMarkdown.ts'
import { greeting, secretLine } from '../src/lib/greetings.ts'
import { uploadSummary } from '../src/lib/api.ts'
import { achievements, publicAchievements } from '../src/config/achievements.ts'
import { bilibiliPlayer, localVideo } from '../src/lib/video.ts'
import { projects } from '../src/config/projects.ts'
import { stat } from 'node:fs/promises'

test('本地导入读取 CSDN 元数据，统一换行，去掉重复标题，保留原文和缩进', async () => {
  const input = [
    '\uFEFF---',
    'title: "云间：第一篇"',
    'description: 冬日手记',
    'tags: Rust，部署 Rust',
    'categories: [技术笔记, 云端]',
    'originalUrl: https://blog.csdn.net/author/article/details/1',
    'status: published',
    '---',
    '# 云间：第一篇',
    '',
    '    fn test() {}',
    '',
    '后记。',
    '',
  ].join('\r\n')
  const article = await importMarkdown(new File([input], 'Cloud 随记.MD'))
  assert.equal(article.title, '云间：第一篇')
  assert.equal(article.summary, '冬日手记')
  assert.equal(article.content_md, '    fn test() {}\n\n后记。\n')
  assert.equal(article.slug, 'cloud-随记')
  assert.deepEqual(article.tags, ['Rust', '部署'])
  assert.equal(article.category, '技术笔记')
  assert.equal(article.status, 'draft')
  assert.equal(article.migrated_from, 'CSDN')
  assert.match(article.original_url, /^https:\/\/blog.csdn.net\//)
})

test('导入备份里的系列、作品、样式与封面，任何发布状态都作为新草稿', () => {
  const draft = parseMarkdown(
    'test.md',
    [
      '---',
      'title: "系列 01"',
      'slug: one_1',
      'summary: 第一章',
      'series: 学习 Rust',
      'seriesOrder: 1',
      'relatedProjects: [rust-node]',
      'stylePreset: night',
      'tags: [Rust, "Web API"]',
      'cover: /images/cover.png',
      'draft: false',
      'status: published',
      '---',
      '正文。',
    ].join('\n'),
  )
  assert.equal(draft.status, 'draft')
  assert.equal(draft.slug, 'one_1')
  assert.equal(draft.series, '学习 Rust')
  assert.equal(draft.series_order, 1)
  assert.deepEqual(draft.related_projects, ['rust-node'])
  assert.equal(draft.style_preset, 'night')
  assert.equal(draft.cover, '/images/cover.png')
  assert.deepEqual(draft.tags, ['Rust', 'Web API'])
  assert.equal(draft.content_md, '正文。')
})

test('普通 Markdown 支持首个 H1 和文件名回退，不把代码块当标题或摘要', () => {
  const body = '```md\n# 不是真标题\n```\n\n# 真标题\n\n你好，**朋友**。'
  const article = parseMarkdown('工程.md', body)
  assert.equal(article.title, '真标题')
  assert.equal(article.summary, '你好，朋友。')
  assert.equal(article.content_md, body)
  assert.equal(parseMarkdown('随笔.md', '只有正文。').title, '随笔')
  assert.equal(parseMarkdown('随笔.md', '标题\n===\n\n正文').title, '标题')
})

test('导入拒绝无效 YAML、别名、错误编码及超限文本，链接独立降级', async () => {
  for (const bad of [
    'title: [',
    'title: &x hi\ntags: [*x]',
  ])
    assert.throws(() => parseMarkdown('cloud.md', '---\n' + bad + '\n---\n文字'))
  const links = parseMarkdown('cloud.md', '---\ncover: javascript:alert(1)\noriginalUrl: //test.test/path\n---\n文字')
  assert.equal(links.cover, null)
  assert.match(links.warnings.join(), /cover/)
  assert.equal(links.original_url, 'https://test.test/path')
  assert.equal(links.content_md, '文字')
  assert.throws(() => parseMarkdown('bad.txt', 'hello'), /\.md/)
  assert.throws(() => parseMarkdown('bad.md', '---\ntitle: Broken'), /结束/)
  assert.throws(() => parseMarkdown('bad.md', 'x'.repeat(500001)), /50 万/)
  await assert.rejects(importMarkdown(new File([new Uint8Array([255, 255])], 'bad.md')), /UTF-8/)
})

test('上传提示按原始总大小计算多图节省率，未缩小时不显示负值', () => {
  const one = { size_bytes: 240, original_size_bytes: 1000, saved_percent: 76, mime_type: 'image/webp' }
  const two = { size_bytes: 1000, original_size_bytes: 1000, saved_percent: 0, mime_type: 'image/gif' }
  assert.equal(uploadSummary([one]), 'WebP · 节省 76% 流量')
  assert.equal(uploadSummary([one, two]), '1 张 WebP · 节省 38% 流量')
  assert.equal(uploadSummary([two]), '节省 0% 流量')
})

test('Kumo 六段本地问候无缝衔接，隐藏台词和第六枚徽章独立', () => {
  const starts = [0, 5, 9, 13, 17, 19]
  const all = starts.map(greeting)
  assert.equal(new Set(all).size, 6)
  for (let hour = 0; hour < 24; hour++)
    assert.equal(greeting(hour), all[starts.findLastIndex((start) => hour >= start)])
  assert(!all.includes(secretLine))
  assert.equal(publicAchievements.length, 6)
  assert.equal(achievements.length, 7)
  assert.equal(achievements.find((a) => a.id === 'knock').name, '轻叩云扉')
})

test('演示视频只允许站内视频和合法 BV 号，配置引用都能找到', async () => {
  for (const path of ['/videos/示例.mp4', '/demo/A-1.webm']) assert.equal(localVideo(path), path)
  for (const path of [
    'https://a.test/a.mp4',
    '//a.test/a.mp4',
    '/../a.mp4',
    '/a/%2E%2E/x.mp4',
    '/v.js',
    '/a.mp4?x=1',
    '/a.mp4\n',
  ])
    assert.equal(localVideo(path), undefined)
  assert.equal(new URL(bilibiliPlayer('BV12ab34')).hostname, 'player.bilibili.com')
  for (const bvid of [undefined, 'BV', 'bv0000', 'BV1&src=test', 'BV0/../', 'BV乱'])
    assert.equal(bilibiliPlayer(bvid), undefined)
  for (const p of projects) {
    if (p.videoUrl) {
      assert.equal(localVideo(p.videoUrl), p.videoUrl)
      assert.ok((await stat('public' + p.videoUrl)).size > 0)
    }
    if (p.bilibiliBvid) assert.ok(bilibiliPlayer(p.bilibiliBvid))
  }
})

test('导入在补充平面汉字边界按码点截断，网址预览不会因孤立代理崩溃', () => {
  for (const n of [94, 95, 96]) {
    const slug = 'a'.repeat(n) + '𠀀字'
    const text = '甲'.repeat(109) + '𠀀文'
    const post = parseMarkdown('原稿.md', '---\nslug: ' + slug + '\n---\n' + text)
    assert.equal(post.slug, Array.from(slug).slice(0, 96).join(''))
    assert.equal(post.summary, '甲'.repeat(109) + '𠀀')
    assert.ok(validSlug(post.slug))
    assert.doesNotThrow(() => decodeURI(readUrl(post.slug)))
  }
  assert.doesNotThrow(() => decodeURI(readUrl('cloud\ud800')))
  assert.equal(parseMarkdown('x.md', '---\nslug: ' + 'a'.repeat(95) + '-end\n---\n正文').slug, 'a'.repeat(95))
})

test('导入校验隐藏字段、系列范围及地址，不清除合法自定义项目', () => {
  const read = (fields) => parseMarkdown('x.md', '---\n' + fields + '\n---\n正文')
  for (const bad of [
    'series: ' + 'a'.repeat(81),
    'migrated_from: ' + '甲'.repeat(81),
    'cover: /' + 'i'.repeat(2048),
    'originalUrl: https://example.org/' + 'x'.repeat(2040),
    'original_url: https://:pass@host',
    'cover: https://host:0',
    'cover: "https://host:"',
    'cover: https://host:65536/x',
    'cover: true',
    'series_order: true',
    'seriesOrder: "5.1"',
    'seriesOrder: 0',
    'series_order: 100001',
    'related_projects: [bad/path]',
    'relatedProjects: [ok, false]',
    'relatedProjects: [' + Array.from({ length: 41 }, (_, i) => 'game-' + i).join(', ') + ']',
  ]) {
    const draft = read(bad)
    assert.match(draft.warnings.join(), /series|migrated_from|cover|original_url|related_projects/, bad)
    assert.equal(draft.content_md, '正文')
    assert.deepEqual(draft.related_projects, [])
    for (const name of ['series', 'series_order', 'cover', 'original_url', 'migrated_from'])
      assert.equal(draft[name], null, bad)
  }
  const custom = read(
    'related_projects: [custom-game, 𠀀-工具]\nseriesOrder: "100000"\noriginalUrl: https://host:8443/path',
  )
  assert.deepEqual(custom.related_projects, ['custom-game', '𠀀-工具'])
  assert.equal(custom.series_order, 100000)
  assert.equal(custom.original_url, 'https://host:8443/path')
  assert.equal(read('series: ' + '𠀀'.repeat(80)).series, '𠀀'.repeat(80))
})

test('导入本地封面、日期与数字时保留正文和隐私，摘要与标签按 Unicode 码点裁剪', async () => {
  for (const cover of ['./img.png', 'images/a.jpg', 'false', 'file:///drive/a.png', '//bad host/a.png']) {
    const tags = ['茶'.repeat(33), ...Array.from({ length: 21 }, (_, i) => '标签' + i)]
    const header = ['---', 'status: private', 'title: !!timestamp 2025-12-04', 'category: 2026',
      'summary: ' + '🍁'.repeat(501), 'cover: ' + cover, 'tags: [' + tags.join(',') + ']', '---'].join('\n')
    const post = await importMarkdown(new File([header + '\n正文\n\n![图](./img.png)'], '云.md'))
    assert.equal(post.title, '2025-12-04T00:00:00.000Z')
    assert.equal(post.category, '2026')
    assert.equal(post.cover, null)
    assert.equal(post.summary, '🍁'.repeat(500))
    assert.equal(post.tags.length, 18)
    assert.equal(post.tags[0], '茶'.repeat(32))
    assert.equal(post.status, 'private')
    assert.equal(post.content_md, '正文\n\n![图](./img.png)')
    for (const key of ['cover', 'summary', 'tags']) assert.ok(post.warnings.some((w) => w.includes(key)))
  }
  const result = parseMarkdown('x.md', '---\nsummary: 123\ncover: //img.example.org/a.jpg\n---\n正文')
  assert.equal(result.cover, 'https://img.example.org/a.jpg')
  assert.equal(result.summary, '123')
  assert.equal(result.warnings, undefined)
})

test('仅剥离第一个实质块的重复 H1，空行和 CRLF 不改变缩进与其余正文', () => {
  for (const gap of ['', '\n', '\n\n', '\n\n\n']) {
    const text = '---\ntitle: 云隙\n---\n' + gap + '# 云隙\n\n    code\n\n# 云隙\n'
    assert.equal(parseMarkdown('a.md', text.replaceAll('\n', '\r\n')).content_md, '    code\n\n# 云隙\n')
  }
  for (const body of ['\n# 其他\n\n文字', '开场\n\n# 云隙', '~~~\n# 云隙\n~~~', '    # 云隙']) {
    assert.equal(parseMarkdown('a.md', '---\ntitle: 云隙\n---\n' + body).content_md, body)
  }
})
