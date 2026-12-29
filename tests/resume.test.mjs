import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { navigation } from '../src/config/site.ts'
import { projects } from '../src/config/projects.ts'
import { resume, skillLevels } from '../src/config/resume.ts'
import { experienceLinks, resumePdf } from '../src/lib/resume.ts'
import { audioOnEntry, audioPolicy, expandedQuery, isResumePath } from '../src/lib/audioPolicy.ts'

function text(value) {
  assert.equal(typeof value, 'string')
  assert.ok(value.trim().length > 0)
}

test('简历为一级入口，资料、教育、荣誉和足迹结构完整', () => {
  assert.deepEqual(
    navigation.filter(([, url]) => url === '/resume/'),
    [['简历', '/resume/']],
  )
  for (const key of ['name', 'headline', 'intro']) text(resume[key])
  assert.equal(typeof resume.sample, 'boolean')
  for (const key of ['location', 'status']) text(resume.meta[key])
  assert.ok(resume.meta.email || resume.meta.github)
  if (resume.meta.github) assert.equal(new URL(resume.meta.github).protocol, 'https:')
  if (resume.meta.email) assert.match(resume.meta.email, /^[^\s@]+@[^\s@]+\.[^\s@]+$/)
  for (const [section, fields] of [
    ['education', ['school', 'degree', 'period', 'focus']],
    ['awards', ['year', 'title', 'result']],
    ['timeline', ['year', 'event']],
    ['experiences', ['title', 'period', 'role', 'summary']],
  ]) {
    assert.ok(Array.isArray(resume[section]) && resume[section].length)
    for (const entry of resume[section]) fields.forEach((key) => text(entry[key]))
  }
  for (const award of resume.awards) assert.ok(['gold', 'sage'].includes(award.tone))
})

test('技能组拥有可读等级，每个项目都能按配置生成有效的链接', () => {
  assert.ok(resume.skillGroups.length)
  for (const group of resume.skillGroups) {
    text(group.title)
    assert.ok(group.skills.length)
    for (const skill of group.skills) {
      text(skill.name)
      assert.ok(skillLevels.includes(skill.level))
    }
  }
  for (const item of resume.experiences) {
    assert.ok(item.stack.length)
    item.stack.forEach(text)
    item.highlights.forEach(text)
    const links = experienceLinks(item, projects)
    if (item.projectSlug) assert.equal(links.project.slug, item.projectSlug)
    for (const href of [links.source, links.detail, links.demo].filter(Boolean))
      assert.match(href, /^(\/(?!\/)|https:\/\/)/)
  }
})

test('通过完整 slug 联动作品详情、试玩与源码，允许独立链接，失效关联阻止发布', () => {
  const demo = experienceLinks({ projectSlug: 'xiaohutao' }, projects)
  assert.equal(demo.project.play, '/demos/xiaohutao/index.html')
  assert.equal(demo.detail, '/works/xiaohutao/')
  assert.ok(demo.source.endsWith('public/demos/xiaohutao/index.html'))
  const example = { slug: 'tool', url: '/try/', sourceUrl: 'https://example.com/source' }
  assert.equal(experienceLinks({ projectSlug: 'tool' }, [example]).demo, '/try/')
  const alternate = { demoUrl: '/', sourceUrl: 'https://example.com/code' }
  const independent = experienceLinks(alternate, [])
  assert.equal(independent.detail, undefined)
  assert.equal(independent.demo, '/')
  assert.equal(experienceLinks({ ...alternate, projectSlug: 'tool' }, [example]).source, alternate.sourceUrl)
  assert.throws(() => experienceLinks({ projectSlug: 'xiaohu' }, projects), /未知作品/)
})

test('静态配置只接受有效站内 PDF，校验内置示例与自定义文件头', async () => {
  for (const path of ['', '  ']) assert.equal(resumePdf(path), undefined)
  for (const path of ['/files/resume.pdf', '/files/云隙 简历.PDF']) assert.equal(resumePdf(path), path)
  for (const path of [
    'https://example.org/a.pdf',
    '//foo/a.pdf',
    '/../a.pdf',
    '/a/%2e%2e/b.pdf',
    '/./a.pdf',
    '/a\\b.pdf',
    '/bad.html',
    'javascript:foo.pdf',
    '/a.pdf?q=1',
    '/a//b.pdf',
  ])
    assert.throws(() => resumePdf(path))
  for (const path of new Set(['/files/resume.pdf', resumePdf(resume.pdfUrl)].filter(Boolean))) {
    const pdf = await readFile('public' + path)
    assert.equal(pdf.toString('ascii', 0, 5), '%PDF-')
    assert.ok(pdf.subarray(-1024).includes('%%EOF'))
  }
})

test('直达简历保持静默，站内已播放时切入简历收起并续播，覆盖锚点、查询参数和 index.html', () => {
  for (const path of ['/resume/', '/resume', '/resume/#honors', '/resume?source=pdf', '/resume/index.html']) {
    assert.ok(isResumePath(path))
    for (const narrow of [false, true]) {
      for (const consumed of [true, false]) {
        assert.equal(audioOnEntry(path, narrow, consumed, false).cancelStart, true)
        const continuing = audioOnEntry(path, narrow, consumed, true)
        assert.equal(continuing.cancelStart, false)
        assert.equal(continuing.compact, true)
        assert.equal(continuing.waiting, false)
        assert.deepEqual(audioPolicy(path, narrow, consumed), {
          quiet: true,
          compact: true,
          automatic: false,
        })
      }
    }
  }
})

test('精确指针宽高同时达标才默认展开首页，内页折叠不改变原有自动起播策略', () => {
  assert.equal(expandedQuery, '(min-width: 1200px) and (min-height: 720px) and (hover: hover) and (pointer: fine)')
  for (const path of [
    '/',
    '/index.html',
    '/studio/',
    '/blog/',
    '/blog/read/?slug=test',
    '/works/',
    '/guestbook/',
    '/about/',
    '/assets/',
    '/notes/',
    '/rss/',
    '/blog/resume/',
    '/resume-lab/',
    '/?to=/resume/',
  ]) {
    assert.equal(isResumePath(path), false)
    for (const narrow of [false, true]) {
      const compact = narrow || !['/', '/index.html', '/?to=/resume/'].includes(path)
      assert.deepEqual(audioPolicy(path, narrow, false), { quiet: false, compact, automatic: true })
      assert.deepEqual(audioPolicy(path, narrow, true), { quiet: false, compact, automatic: false })
    }
  }
})
