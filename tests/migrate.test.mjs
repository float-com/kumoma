import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readdir, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { parse } from 'yaml'

// 所有导入都在单独的临时目录运行，图床使用本地替身，绝不改动本人文章。
async function fixture(t, source) {
  const cwd = await mkdtemp(join(tmpdir(), 'kumoma-test-'))
  t.after(() => rm(cwd, { recursive: true, force: true }))
  await mkdir(join(cwd, 'input'))
  await writeFile(join(cwd, 'input/Sample Post.md'), source)
  const mock = `globalThis.fetch = async (url, options) => {
    if (!url.startsWith('https://img-blog.csdnimg.cn/') || options.headers.Referer) throw Error(url)
    console.log('request', url)
    if (url.endsWith('/not-image')) return new Response('<html>', {headers:{'content-type':'text/html'}})
    if (url.endsWith('/bad')) return new Response('missing', {status: 404})
    console.log('download')
    return new Response(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAF/gL+KTs7XQAAAABJRU5ErkJggg==', 'base64'), {headers: {'content-type': 'image/png'}})
  }`
  await writeFile(join(cwd, 'mock.mjs'), mock)
  const run = (...args) =>
    spawnSync(
      process.execPath,
      [
        '--import',
        './mock.mjs',
        resolve('scripts/migrate-csdn.mjs'),
        ...(args[0]?.endsWith('.md') ? args : ['input', ...args]),
      ],
      { cwd, encoding: 'utf8' },
    )
  const read = () => readFile(join(cwd, 'src/content/blog/sample-post.md'), 'utf8')
  return { cwd, run, read }
}

test('清洗元数据，迁移封面、Markdown、HTML 和引用式图片，保留代码示例', async (t) => {
  const img = 'https://img-blog.csdnimg.cn/pic.png?size=640'
  const example = '![代码示例](' + img + ')'
  const { run, read, cwd } = await fixture(
    t,
    [
      '---',
      'title: 示例',
      'date: 2026-10-10',
      'tags: Rust，开发',
      'cover: ' + img,
      'originalUrl: https://blog.csdn.net/example/article/details/123',
      '---',
      '# 示例',
      '',
      '这是摘要。',
      '',
      '![预览](' + img + ' "说明")',
      '',
      '<img src="' + img + '" />',
      '',
      '![引用][ref]',
      '',
      '[ref]: ' + img,
      '',
      '~~~md',
      example,
      '~~~',
    ].join('\n'),
  )
  const result = run()
  assert.equal(result.status, 0, result.stderr)
  assert.equal(result.stdout.match(/download/g)?.length, 1)
  const text = await read()
  const data = parse(text.split('---')[1])
  assert.equal(data.title, '示例')
  assert.equal(data.summary, '这是摘要。')
  assert.deepEqual(data.tags, ['Rust', '开发'])
  assert.equal(data.migratedFrom, 'CSDN')
  assert.equal(data.draft, false)
  assert.match(data.cover, /^\/images\/blog\/sample-post\/.+\.png$/)
  assert.equal(text.split(data.cover).length - 1, 4)
  assert.ok(text.includes(example))
  assert.equal((await readdir(join(cwd, 'public/images/blog/sample-post'))).length, 1)
  assert.match(run().stdout, /跳过已有文章/)
  assert.equal(run('--force').status, 0)
})

test('失败时保留原图并写入草稿，域名后缀仿冒不会触发下载', async (t) => {
  const { run, read } = await fixture(
    t,
    '# 迁移试验\n\n![原图](https://img-blog.csdnimg.cn/bad)\n\n![其他](https://csdnimg.cn.invalid/a.png)',
  )
  const result = run()
  assert.equal(result.status, 1)
  assert.match(result.stderr, /HTTP 404/)
  assert.doesNotMatch(result.stderr, /invalid/)
  const text = await read()
  assert.match(text, /draft: true/)
  assert.match(text, /img-blog.csdnimg.cn\/bad/)
  assert.match(text, /csdnimg.cn.invalid\/a.png/)
})

const imageHost = 'https://img-blog.csdnimg.cn/'
test('单篇迁移优先移除水印与锚点，保留其他查询参数和原始编码', async (t) => {
  const raw =
    imageHost +
    'a.png?x-oss-process=image/watermark,foo&size=300&token=a%20b&WaterMark=x&style=fooWatermark#pic_center'
  const { run, read } = await fixture(t, '# 初夏\n\n![风景](' + raw + ')')
  const result = run('input/Sample Post.md')
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(
    result.stdout.split(/\r?\n/).filter((line) => line.startsWith('request ')),
    ['request ' + imageHost + 'a.png?size=300&token=a%20b'],
  )
  assert.match(await read(), /!\[风景\]\(\/images\/blog\/sample-post\//)
})

test('干净地址返回 404 或网页时才回退原带参图片，成功后保留发布状态', async (t) => {
  for (const name of ['bad', 'not-image']) {
    const raw = imageHost + name + '?x-oss-process=image/watermark,test'
    const { run, read } = await fixture(t, '# 山谷\n\n![标记](' + raw + '#pic_center)')
    const result = run()
    assert.equal(result.status, 0, result.stderr)
    assert.match(result.stderr, /回退原带参链接/)
    assert.deepEqual(
      result.stdout.split(/\r?\n/).filter((line) => line.startsWith('request ')),
      ['request ' + imageHost + name, 'request ' + raw],
    )
    assert.match(await read(), /draft: false/)
  }
})

test('单篇和目录试跑均列出元数据与图片对照，不发请求、不写文件，force 也不例外', async (t) => {
  const raw = imageHost + 'original.png?x-oss-process=image/watermark,a#pic_center'
  const { cwd, run } = await fixture(
    t,
    [
      '---',
      'date: 2026-01-02',
      'categories: 游戏开发',
      'tags: [云隙, Python]',
      'cover: ' + raw,
      '---',
      '# 光斑',
      '',
      '![图一](' + raw + ')',
      '',
      '~~~',
      '![示例](' + raw + ')',
      '~~~',
    ].join('\n'),
  )
  const before = await readdir(cwd, { recursive: true })
  for (const args of [['input/Sample Post.md', '--dry-run', '--force'], ['--dry-run']]) {
    const result = run(...args)
    assert.equal(result.status, 0, result.stderr)
    for (const term of [
      'sample-post',
      '光斑',
      '游戏开发',
      '云隙、Python',
      '2026-01-02',
      '图片总数 2',
      raw,
      '去水印后 ' + imageHost + 'original.png',
    ])
      assert.ok(result.stdout.includes(term), result.stdout)
    assert.doesNotMatch(result.stdout, /request|download/)
    assert.deepEqual(await readdir(cwd, { recursive: true }), before)
  }
})

test('Markdown 图片查询串包含 HTML 实体时完整替换地址并保留标题', async (t) => {
  const raw = imageHost + 'cloud.png?size=2&amp;x-oss-process=image/watermark,a#pic_center'
  const { run, read } = await fixture(t, '# 光影\n\n![银杏](' + raw + ' "树影")')
  const result = run()
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /request https:\/\/img-blog\.csdnimg\.cn\/cloud\.png\?size=2\r?\n/)
  assert.match(await read(), /!\[银杏\]\(\/images\/blog\/sample-post\/[0-9a-f]+\.png "树影"\)/)
})
