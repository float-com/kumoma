import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { columnCovers } from '../src/config/columnCovers.ts'
import { site } from '../src/config/site.ts'
import { defaultColumn, fallbackColumnCover, matchColumnCover, recommendColumnCover, themes, volumes } from '../src/lib/columns.ts'

test('十五个日常均有独立 WebP、场景、书脊和可命中的主题', () => {
  const cases = {
    algorithm: ['算法', 'C++', '数据结构', 'LeetCode'],
    architecture: ['系统设计', '分布式'],
    'artificial-intelligence': ['RAG', 'LLM', 'Agent', 'AI', 'Training AI', 'ＡＩ'],
    'daily-life': ['Daily', '生活随笔'],
    database: ['SQL', 'MySQL', 'SQLite', 'Redis'],
    engineering: ['给排水', 'CAD', '工程图'],
    frontend: ['JavaScript', 'React', '前端'],
    'game-development': ['独立游戏', 'Godot'],
    java: ['Java', 'Spring', 'JVM', 'SpringBoot'],
    linux: ['Linux', '运维'],
    network: ['计算机网络', 'TCP'],
    python: ['Python3', 'FastAPI'],
    reading: ['读书', 'Reading'],
    security: ['网络安全', 'Security'],
    tooling: ['开发工具', 'Git'],
  }
  assert.deepEqual(columnCovers.map((c) => c.id).sort(), Object.keys(cases).sort())
  for (const cover of columnCovers) {
    assert.ok(cover.label && cover.scene && themes[cover.theme])
    assert.equal(cover.src, '/images/columns/kumo/' + cover.id + '.webp')
    for (const keyword of cases[cover.id]) {
      assert.equal(recommendColumnCover('我的 ' + keyword.toUpperCase() + ' 专栏', [cover.src]), cover)
    }
  }
  assert.equal(matchColumnCover('Train'), undefined)
})

test('未命中时避开已用封面，耗尽后仍按归一化名称确定性分配', () => {
  const used = new Set()
  for (let i = 0; i < columnCovers.length; i++) {
    const chosen = recommendColumnCover('山间来信', used)
    assert.equal(used.has(chosen.src), false)
    used.add(chosen.src)
  }
  const src = recommendColumnCover('山间来信').src
  assert.equal(recommendColumnCover(' 山间来信 ', used).src, src)
  assert.notEqual(recommendColumnCover('山间来信', [src + '?v=2#x']).src, src)
  assert.equal(recommendColumnCover('山间来信', Array.from(used).reverse()).src, src)
  assert.equal(fallbackColumnCover('给排水', used).id, 'engineering')
  assert.equal(fallbackColumnCover('FastAPI', used).id, 'python')
})

test('前台按保存值复原，文章变更不会重选封面或给和纸专栏自动配图', () => {
  const settings = [{ ...defaultColumn('Python'), cover: recommendColumnCover('Java').src, theme: 'indigo' }]
  const post = { title: '序', category: 'Python' }
  for (const posts of [[post], [post, { ...post, title: '续篇' }]]) {
    const [book] = volumes(posts, JSON.parse(JSON.stringify(settings)))
    assert.equal(book.cover, settings[0].cover)
    assert.equal(book.theme, 'indigo')
    assert.equal(volumes(posts)[0].cover, '')
  }
})

test('关于页两排技术栈来自站点配置，循环副本不重复朗读', () => {
  assert.equal(site.techStack.length, 2)
  for (const row of site.techStack) {
    assert.ok(row.length)
    for (const [label, tone] of row) {
      assert.ok(label.trim())
      assert.ok(['amber', 'sage', 'gold'].includes(tone))
    }
  }
  const page = readFileSync('src/pages/about.astro', 'utf8')
  assert.match(page, /site\.techStack\.map/)
  assert.match(page, /aria-hidden=\{i >= row\.length/)
  assert.doesNotMatch(page, /stackRow[AB]/)
})
