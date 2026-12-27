import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFile, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { readUrl, staticSlug } from '../src/lib/articles.ts'
import { checkBlogTree } from '../src/lib/staticBlog.ts'
import { checkRegistry, scanDocument } from '../scripts/static-audit.mjs'

const base = new URL('https://test.invalid/')
const item = { slug: '云隙', title: '云隙手记', date: '2026-01-01' }

test('巡检只检查真实引用，保留 script.src、岛屿、CSS 与 SVG，并标注错误来源', () => {
  const markup = [
    '<pre><code>&lt;img src="/demo/a.png"&gt;</code></pre>',
    '<pre><img src="/demo/pre.png"></pre><code><img src="/demo/code.png"><a href="/rss.xml">示例</a></code>',
    '<script src="/app.js">const example = \'<img src="/demo/b.png">\'</script>',
    '<img src="/images/real.png">',
    '<astro-island component-url="/bundle.js"></astro-island>',
    '<a href="/blog/%E4%BA%91%E9%9A%99/">云隙</a>',
  ].join('\n')
  const { references, anchors } = scanDocument('sample.html', markup, base)
  assert.deepEqual([...anchors], ['/blog/%E4%BA%91%E9%9A%99/'])
  assert.deepEqual([...references.keys()], ['/app.js', '/images/real.png', '/bundle.js', '/blog/云隙/'])
  assert.ok(
    scanDocument('a.svg', '<svg><use xlink:href="/icons.svg#play"/></svg>', base).references.has(
      '/icons.svg',
    ),
  )
  assert.ok(scanDocument('a.css', 'div{background:url(missing.png)}', base).references.has('/missing.png'))
  for (const value of ['/bad%zz', 'http://[bad'])
    assert.throws(() => scanDocument('file.html', '<img src="' + value + '">', base), /file.html.*src=/)
})

test('静态清单必须与真实正文一一对应，保留 read 路由但允许在线查询 read', () => {
  const file = 'blog/云隙/index.html'
  const { articles } = scanDocument(file, '<div data-static-post="云隙"><p>正文</p></div>', base)
  const generated = new Map([[file, articles]])
  assert.deepEqual([...checkRegistry([item], generated)], [item.slug])
  for (const slug of ['read', 'a'.repeat(97), 'bad/sub', 'bad?', 42])
    assert.throws(() => checkRegistry([{ ...item, slug }], generated), /static-posts.json/)
  assert.throws(() => staticSlug('read', 'read.md'), /read.md.*\/blog\/read\//)
  assert.equal(readUrl('read'), '/blog/read/?slug=read')
  assert.throws(() => checkRegistry([item, item], generated), /重复/)
  assert.throws(() => checkRegistry([item], new Map()), /正文页/)
  assert.throws(() => checkRegistry([item], new Map([[file, ['别的文章']]])), /正文页/)
  assert.throws(() => checkRegistry([], generated), /不一致/)
  assert.throws(() => scanDocument(file, '<div data-static-post="云隙"> </div>', base), /正文为空/)
})

test('Astro 增量缓存会因入口 schema 收紧而失效，单层路径和保留字在加载前报错', async (t) => {
  assert.equal(existsSync('src/content/config.ts'), false)
  const config = await readFile('src/content.config.ts', 'utf8')
  assert.match(config, /defineCollection\(/)
  assert.match(config, /pattern:\s*['"]\*\.md['"]/)
  // 仅在忽略目录内创建一个小型独立 Astro 工程，复用父工程 node_modules，不修改实际内容或缓存。
  await mkdir('.astro', { recursive: true })
  const parent = await realpath('.astro')
  const root = await mkdtemp(join(parent, 'contract-'))
  t.after(async () => {
    const path = await realpath(root)
    assert.equal(dirname(path), parent)
    await rm(path, { recursive: true, force: true })
  })
  const source = join(root, 'src/content/blog')
  const entry = join(root, 'src/content.config.ts')
  for (const dir of [source, join(root, 'src/lib'), join(root, 'src/pages')])
    await mkdir(dir, { recursive: true })
  await writeFile(join(root, 'package.json'), '{"name":"kumoma-test","type":"module","private":true}')
  await writeFile(
    join(root, 'src/pages/index.astro'),
    "---\nimport { getCollection } from 'astro:content'\nconst articles = await getCollection('blog')\n---\n{articles.map(({id}) => id)}",
  )
  for (const name of ['articles.ts', 'staticBlog.ts', 'siteDate.ts'])
    await copyFile('src/lib/' + name, join(root, 'src/lib', name))
  const md = '---\ntitle: 一篇\npubDate: 2026-01-01\ntags: []\ncategory: 测试\nsummary: 片段\n---\n\n正文\n'
  await writeFile(entry, config)
  await writeFile(join(source, 'sample.md'), md)
  const run = (command) =>
    spawnSync(process.execPath, [resolve('node_modules/astro/astro.js'), command], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' },
      timeout: 60000,
    })
  const sync = run('sync')
  assert.equal(sync.status, 0, sync.stdout + sync.stderr)
  const strict = config.replace('title: z.string()', 'title: z.string().min(300)')
  assert.notEqual(strict, config)
  await writeFile(entry, strict)
  const invalid = run('build')
  assert.notEqual(invalid.status, 0)
  assert.match(invalid.stdout + invalid.stderr, /300/)
  await writeFile(entry, config)
  const fixed = run('build')
  assert.equal(fixed.status, 0, fixed.stdout + fixed.stderr)
  assert.match(await readFile(join(root, 'dist/index.html'), 'utf8'), /sample/)
  const expectFailure = (pattern) => {
    const result = run('build')
    assert.equal(result.error, undefined)
    assert.notEqual(result.status, 0)
    assert.match(result.stdout + result.stderr, pattern)
  }
  await writeFile(join(source, 'alias.md'), md.replace('title:', 'slug: read\ntitle:'))
  expectFailure(/alias\.md.*\/blog\/read\//)
  await writeFile(join(source, 'alias.md'), md.replace('title:', 'slug: sample\ntitle:'))
  expectFailure(/Slug 重复.*sample/)
  await rm(join(source, 'alias.md'))
  await writeFile(join(source, 'read.md'), md)
  assert.throws(() => checkBlogTree(source), /read.md.*\/blog\/read\//)
  expectFailure(/read\.md.*\/blog\/read\//)
  await rm(join(source, 'read.md'))
  await mkdir(join(source, 'nested'))
  await writeFile(join(source, 'nested/sample.md'), md)
  assert.throws(() => checkBlogTree(source), /单层.*nested.*sample.md/)
  expectFailure(/单层.*nested.*sample\.md/)
})
