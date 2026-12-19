import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { parse } from 'yaml'
import { parsePapers } from '../src/lib/papers.ts'
import { seriesFor, forProject } from '../src/lib/series.ts'
import { notes } from '../src/config/notes.ts'
import { achievements } from '../src/config/achievements.ts'
import { projects } from '../src/config/projects.ts'

test('系列按编号、日期排序，关联作品只匹配完整 slug 且保留文章顺序', () => {
  const entries = [
    {
      id: 'a',
      data: {
        pubDate: new Date('2026-04-12'),
        series: '部署',
        relatedProjects: ['rust-node', 'tea-ledger'],
      },
    },
    { id: 'b', data: { pubDate: new Date('2026-04-11'), series: '部署', seriesOrder: 1 } },
    {
      id: 'c',
      data: {
        pubDate: new Date('2026-04-10'),
        series: '部署',
        seriesOrder: 2,
        relatedProjects: ['rust-node'],
      },
    },
    { id: 'd', data: { pubDate: new Date('2026-04-09'), series: '部署' } },
    { id: 'e', data: { pubDate: new Date('2026-04-08'), series: '游戏', seriesOrder: 1 } },
    { id: 'f', data: { pubDate: new Date('2026-04-07') } },
  ]
  assert.deepEqual(
    seriesFor(entries, '部署').map((p) => p.id),
    ['b', 'c', 'd', 'a'],
  )
  assert.deepEqual(seriesFor(entries, undefined), [])
  assert.deepEqual(
    forProject(entries, 'rust-node').map((p) => p.id),
    ['a', 'c'],
  )
  assert.deepEqual(forProject(entries, 'rust'), [])
  assert.deepEqual(
    entries.map((p) => p.id),
    ['a', 'b', 'c', 'd', 'e', 'f'],
  )
})

test('本地纸笺只读取有效数据，保留普通文本，遇到损坏的存储阻止覆盖', () => {
  const paper = { id: 'one', name: '橘子', message: '留一句 <b>早安</b>', mood: '晴朗', date: '2026-12-19' }
  assert.deepEqual(parsePapers(null), [])
  const invalid = [
    null,
    true,
    { ...paper, mood: '无效' },
    { ...paper, name: '   ' },
    { ...paper, message: '字'.repeat(97) },
    { ...paper, date: null },
  ]
  assert.deepEqual(parsePapers(JSON.stringify([paper, ...invalid])), [paper])
  assert.throws(() => parsePapers('not-json'))
  assert.throws(() => parsePapers('{}'))
})

test('动态与成就标识唯一，动态日期有效，首页胶囊使用最新一条', () => {
  for (const list of [notes, achievements]) {
    assert.equal(list.length, new Set(list.map((item) => item.id)).size)
    assert.ok(list.every((item) => item.id.trim().length > 0))
  }
  const dates = notes.map((n) => Date.parse(n.date))
  assert.ok(dates.every(Number.isFinite))
  assert.deepEqual(
    dates,
    [...dates].sort((a, b) => b - a),
  )
})

test('博客中引用的作品均存在，同一专栏没有重复序号', async () => {
  const known = new Set(projects.map((project) => project.slug))
  const serial = new Set()
  const dir = 'src/content/blog'
  for (const file of await readdir(dir, { recursive: true })) {
    if (!file.endsWith('.md')) continue
    const text = await readFile(dir + '/' + file, 'utf8')
    const data = parse(text.replaceAll('\r\n', '\n').split(/^---\s*$/m)[1]) ?? {}
    if (data.draft) continue
    for (const slug of data.relatedProjects ?? [])
      assert.ok(known.has(slug), file + ' 引用了不存在的作品 ' + slug)
    if (data.series && data.seriesOrder != null) {
      const key = JSON.stringify([data.series, data.seriesOrder])
      assert.ok(!serial.has(key), file + ' 专栏序号重复 ' + key)
      serial.add(key)
    }
  }
})
