import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readdir, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { parse } from 'yaml'

// 所有导入都在单独的临时目录运行，图床使用本地替身，绝不改动本人文章。
async function fixture(t, source) {
  const cwd = await mkdtemp(join(tmpdir(), 'hu-atelier-test-'))
  t.after(() => rm(cwd, { recursive: true, force: true }))
  await mkdir(join(cwd, 'input'))
  await writeFile(join(cwd, 'input/Sample Post.md'), source)
  const mock = `globalThis.fetch = async (url, options) => {
    if (!url.startsWith('https://img-blog.csdnimg.cn/') || options.headers.Referer) throw Error(url)
    if (url.endsWith('/bad')) return new Response('missing', {status: 404})
    console.log('download')
    return new Response(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAF/gL+KTs7XQAAAABJRU5ErkJggg==', 'base64'), {headers: {'content-type': 'image/png'}})
  }`
  await writeFile(join(cwd, 'mock.mjs'), mock)
  const run = (...args) =>
    spawnSync(
      process.execPath,
      ['--import', './mock.mjs', resolve('scripts/migrate-csdn.mjs'), 'input', ...args],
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
