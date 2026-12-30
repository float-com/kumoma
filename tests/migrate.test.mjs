import test from 'node:test'
import assert from 'node:assert/strict'
import { link, mkdtemp, mkdir, readdir, readFile, realpath, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { validSlug } from '../src/lib/articles.ts'
import { parse } from 'yaml'

// 所有导入都在单独的临时目录运行，图床使用本地替身，绝不改动本人文章。
async function fixture(t, source) {
  const parent = await realpath(tmpdir())
  const cwd = await mkdtemp(join(parent, 'kumoma-test-'))
  t.after(async () => {
    const path = await realpath(cwd)
    assert.equal(dirname(path), parent)
    await rm(path, { recursive: true, force: true })
  })
  await mkdir(join(cwd, 'input'))
  await writeFile(join(cwd, 'input/Sample Post.md'), source)
  const mock = `globalThis.fetch = async (url, options) => {
    if (!url.startsWith('https://img-blog.csdnimg.cn/') || options.headers.Referer) throw Error(url)
    console.log('request', url)
    if (url.endsWith('/not-image')) return new Response('<html>', {headers:{'content-type':'text/html'}})
    if (url.endsWith('/redirect')) return new Response(new ReadableStream({
      cancel(){ console.log('redirect canceled') }
    }), {status:302, headers:{location:'http://[invalid'}})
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

test('迁移时显式引用 YAML 1.1 歧义文本，保留标签与真正的布尔草稿开关', async (t) => {
  const tags = ['ON', 'OFF', 'yes', 'no', 'true', 'false']
  const { run, read } = await fixture(
    t,
    '---\ntitle: yes\ncategory: OFF\nsummary: false\ntags: [ON, OFF, yes, no, true, false]\ndraft: false\n---\n正文',
  )
  const result = run()
  assert.equal(result.status, 0, result.stderr)
  const header = (await read()).split('---')[1]
  for (const version of ['1.1', '1.2']) {
    const meta = parse(header, { version })
    assert.equal(meta.title, 'yes')
    assert.equal(meta.category, 'OFF')
    assert.equal(meta.summary, 'false')
    assert.deepEqual(meta.tags, tags)
    assert.equal(meta.draft, false)
  }
})

test('拒绝非公开、冲突或无法确认的可见性，强制迁移也不下载封面和正文图片', async (t) => {
  const img = 'https://img-blog.csdnimg.cn/private.png'
  const source = (flag) => ['---', flag, 'cover: ' + img, '---', '![图](' + img + ')'].join('\n')
  const flags = [
    'draft: true', 'draft: "true"', 'status: private', 'status: draft', 'status: vip', 'status: member',
    'status: null', 'visibility: private', 'access: member', 'source_visibility: read_need_vip',
    'csdnReadType: private', 'csdnStatus: 64', 'status: published\ndraft: true', 'private: true',
    '<<: { visibility: private }', 'isDraft: true', 'visible: false', '" status ": private',
  ]
  const { cwd, run } = await fixture(t, source(flags[0]))
  for (const [i, flag] of flags.entries())
    if (i) await writeFile(join(cwd, 'input', 'article-' + i + '.md'), '\uFEFF\n\n' + source(flag))
  const result = run('--force')
  assert.equal(result.status, 1)
  assert.equal(result.stderr.match(/拒绝公开迁移/g)?.length, flags.length, result.stderr)
  assert.doesNotMatch(result.stdout, /request|download/)
  assert.deepEqual(await readdir(join(cwd, 'src/content/blog')), [])
  await assert.rejects(readdir(join(cwd, 'public/images/blog')), { code: 'ENOENT' })
})

test('E4 通用隐藏键及含空白的别名一律在下载和落盘前拒绝', async (t) => {
  const flags = [
    'published: false', 'is_published: false', 'hidden: true', 'unlisted: true',
    'listed: false', '"is private": true', '"Is - Hidden": true', 'isPublished: "true"',
    'hidden: "false"', 'status: published\nunlisted: true',
  ]
  const image = 'https://img-blog.csdnimg.cn/hidden.png'
  const article = (flag) => ['---', flag, 'cover: ' + image, '---', '![正文](' + image + ')'].join('\n')
  const { cwd, run } = await fixture(t, article(flags[0]))
  for (const [i, flag] of flags.entries())
    if (i) await writeFile(join(cwd, 'input', 'hidden-' + i + '.md'), article(flag))
  const result = run('--force')
  assert.equal(result.status, 1)
  assert.equal(result.stderr.match(/拒绝公开迁移/g)?.length, flags.length, result.stderr)
  assert.doesNotMatch(result.stdout, /request|download/)
  assert.deepEqual(await readdir(join(cwd, 'src/content/blog')), [])
  await assert.rejects(readdir(join(cwd, 'public/images/blog')), { code: 'ENOENT' })
})

test('E4 显式公开且未隐藏的通用标记允许迁移', async (t) => {
  const { run, read } = await fixture(t, [
    '---', 'published: true', '"is Published": true', 'listed: true', 'hidden: false',
    'is-hidden: false', 'unlisted: false', '---', '公开正文',
  ].join('\n'))
  const result = run()
  assert.equal(result.status, 0, result.stderr)
  assert.match(await read(), /公开正文/)
})

test('显式公开的整理稿允许迁移，后续受限稿不能覆盖已生成的正文', async (t) => {
  const { cwd, run, read } = await fixture(t, '---\nstatus: published\naccess: public\nsource_visibility: public\ndraft: false\n---\n公开')
  assert.equal(run().status, 0)
  const saved = await read()
  await writeFile(join(cwd, 'input/Sample Post.md'), '---\nvisibility: private\n---\n私密')
  assert.equal(run('--force').status, 1)
  assert.equal(await read(), saved)
})

test('纯空格的标题优先回退到正文一级标题，没有标题时使用文件名', async (t) => {
  for (const [prefix, expected] of [
    ['# 旅途\n\n', '旅途'],
    ['', 'Sample Post'],
  ]) {
    const { run, read } = await fixture(t, '---\ntitle: "   "\n---\n' + prefix + '正文')
    const result = run()
    assert.equal(result.status, 0, result.stderr)
    const contents = await read()
    assert.equal(parse(contents.split('---')[1]).title, expected)
    assert.equal(contents.split('---')[2].trim(), '正文')
  }
})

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

test('首行 H1 含图片时以去标题后的原文重新定位，替换长短链接均不截断正文', async (t) => {
  const title = '# 云隙![](' + imageHost + 'unused-' + 'a'.repeat(300) + ')'
  const paragraphs = '第一段有 **加粗** 和标点。\n\n第二段。\n\n    保留缩进'
  for (const name of ['a', 'b'.repeat(180), 'bad', '']) {
    const url = imageHost + name
    const body = paragraphs + (name ? '\n\n![正文](' + url + ' "插图")\n\n末段' : '')
    const { run, read } = await fixture(t, title + '\n\n' + body)
    const result = run()
    assert.equal(result.status, name === 'bad' ? 1 : 0, result.stderr)
    assert.doesNotMatch(result.stdout, /unused-/)
    const file = createHash('sha256').update(url).digest('hex').slice(0, 16) + '.png'
    const expected = name && name !== 'bad' ? body.replace(url, '/images/blog/sample-post/' + file) : body
    assert.equal((await read()).split('\n---\n\n')[1], expected + '\n')
  }
})

test('强制迁移遇图片下载失败时保留已有目标', async (t) => {
  const { cwd, run, read } = await fixture(t, '# 标题\n\n旧稿')
  assert.equal(run().status, 0)
  const before = await read()
  await writeFile(join(cwd, 'input/Sample Post.md'), '# 标题\n\n![失效](' + imageHost + 'bad)\n\n新稿')
  assert.equal(run('--force').status, 1)
  assert.equal(await read(), before)
})

test('迁移长文件名后缀稳定、前缀相同也不撞名，拒绝静态 read', async (t) => {
  const { cwd, run } = await fixture(t, '普通正文')
  const names = [
    'a'.repeat(78) + '𠀀' + 't'.repeat(28) + '1',
    'a'.repeat(78) + '𠀀' + 't'.repeat(28) + '2',
    '★★★',
  ]
  for (const name of names) await writeFile(join(cwd, 'input', name + '.md'), '# 标题\n\n' + name)
  const result = run()
  assert.equal(result.status, 0, result.stderr)
  const output = join(cwd, 'src/content/blog')
  const files = await readdir(output)
  assert.equal(files.length, 4)
  for (const file of files) assert.ok(validSlug(file.slice(0, -3)), file)
  assert.equal(files.filter((f) => f.includes('𠀀-')).length, 2)
  const overwrite = run('--force')
  assert.equal(overwrite.status, 0, overwrite.stderr)
  assert.deepEqual(await readdir(output), files)
  await writeFile(join(cwd, 'input/Read.md'), '# 保留\n\n正文')
  const reserved = run('input/Read.md', '--force')
  assert.equal(reserved.status, 1)
  assert.match(reserved.stderr, /Read.md.*\/blog\/read\//)
  assert.deepEqual(await readdir(output), files)
})

test('强制迁移短暂占用后可原子替换，持续占用时保留旧文并清理临时文件', async (t) => {
  const { cwd, run, read } = await fixture(t, '旧版')
  assert.equal(run().status, 0)
  const simulate = (failures) =>
    writeFile(
      join(cwd, 'mock.mjs'),
      `
    import fs from 'node:fs/promises'
    import { syncBuiltinESMExports } from 'node:module'
    const original = fs.rename
    let remaining = ${failures}
    fs.rename = async (...args) => {
      if (remaining-- > 0) throw Object.assign(new Error('占用中'), {
        code: process.platform === 'win32' ? 'EPERM' : 'EBUSY',
      })
      return original(...args)
    }
    syncBuiltinESMExports()
  `,
    )
  const input = join(cwd, 'input/Sample Post.md')
  await writeFile(input, '第二版')
  await simulate(2)
  const updated = run('--force')
  assert.equal(updated.status, 0, updated.stderr)
  const previous = await read()
  assert.match(previous, /第二版/)
  await writeFile(input, '第三版')
  await simulate(20)
  const blocked = run('--force')
  assert.equal(blocked.status, 1)
  assert.match(blocked.stderr, /占用中/)
  assert.equal(await read(), previous)
  assert.deepEqual(await readdir(join(cwd, 'src/content/blog')), ['sample-post.md'])
})

test('同一文件、Windows 大小写别名与硬链接目标在 force 下仍保留输入字节', async (t) => {
  const { cwd, run } = await fixture(t, '\uFEFF# 原件\r\n\r\n正文')
  const source = join(cwd, 'input/Sample Post.md')
  const dir = join(cwd, 'src/content/blog')
  await mkdir(dir, { recursive: true })
  await link(source, join(dir, 'sample-post.md'))
  const original = await readFile(source)
  const aliases = ['input/Sample Post.md', 'src/content/blog/sample-post.md']
  if (process.platform === 'win32') aliases.push('src/content/blog/SAMPLE-POST.md')
  for (const input of aliases) {
    const result = run(input, '--force')
    assert.equal(result.status, 1)
    assert.match(result.stderr, /来源不能是目标文章本身/)
    assert.deepEqual(await readFile(source), original)
  }
})

test('拒绝错误 YAML 类型、更新时间与原文地址，已有目标保持逐字一致', async (t) => {
  const { cwd, run, read } = await fixture(t, '原目标')
  assert.equal(run().status, 0)
  const before = await read()
  for (const front of [
    '[one, two]',
    'true',
    'updatedDate: never',
    'updatedDate: 2026-02-30',
    'originalUrl: broken',
    'originalUrl: "https://host:"',
    'originalUrl: 4',
  ]) {
    await writeFile(join(cwd, 'input/Sample Post.md'), '---\n' + front + '\n---\n正文')
    const result = run('--force')
    assert.equal(result.status, 1, front)
    assert.match(result.stderr, /YAML|updatedDate|originalUrl/)
    assert.equal(await read(), before)
  }
})

test('嵌套图注只替换真正的图片目的地址，保留标题、转义和无关 HTML 属性', async (t) => {
  const url = imageHost + 'a.png'
  const local =
    '/images/blog/sample-post/' + createHash('sha256').update(url).digest('hex').slice(0, 16) + '.png'
  const lines = (target) =>
    [
      '![图注 [链接](' + url + ')](' + target + ' "标题")',
      '![转义 \\] 文本](<' + target + '>)',
      '<img data-src="' + url + '" src=' + target + ' alt="图注">',
      "<img SRC = '" + target + '\' alt="示例">',
      '![引用][ref]',
      '[ref]: <' + target + '> "标题"',
    ].join('\n\n')
  const { run, read } = await fixture(t, '# 云隙\n\n' + lines(url))
  const result = run()
  assert.equal(result.status, 0, result.stderr)
  assert.equal((await read()).split('\n---\n\n')[1], lines(local) + '\n')
})

test('重定向 Location 无法解析时先释放响应流再报告失败', async (t) => {
  const { run, read } = await fixture(t, '![图](' + imageHost + 'redirect)')
  const result = run()
  assert.equal(result.status, 1)
  assert.match(result.stdout, /redirect canceled/)
  assert.match(await read(), /draft: true/)
})

test('迁移试跑显示东八区日历，写入 UTC 时间点或不带时间的原始日历日', async (t) => {
  for (const [input, stored] of [
    ['2026-12-11T00:30:00+08:00', '2026-12-10T16:30:00.000Z'],
    ['2026-12-10T09:00:00-07:00', '2026-12-10T16:00:00.000Z'],
    ['2026-12-11 00:30:00', '2026-12-10T16:30:00.000Z'],
    ['2026-12-11', '2026-12-11'],
  ]) {
    const { run, read } = await fixture(t, '---\ntitle: 时间\npubDate: "' + input + '"\n---\n\n正文')
    const dry = run('--dry-run')
    assert.equal(dry.status, 0, dry.stderr)
    assert.match(dry.stdout, /日期 2026-12-11/)
    const result = run()
    assert.equal(result.status, 0, result.stderr)
    assert.equal(parse((await read()).split('\n---\n\n')[0]).pubDate, stored)
  }
})

test('首行允许 Markdown 缩进，更新时间转换为后端可解析的 UTC 日期', async (t) => {
  const { run, read } = await fixture(
    t,
    '---\ntitle: 云隙\nupdatedDate: 0\n---\n\n  # 云隙 ![](' +
      imageHost +
      'unused)\n\n    第一行代码\n\n末段',
  )
  const result = run()
  assert.equal(result.status, 0, result.stderr)
  assert.doesNotMatch(result.stdout, /unused/)
  const [header, body] = (await read()).split('\n---\n\n')
  assert.equal(body, '    第一行代码\n\n末段\n')
  assert.equal(parse(header).updatedDate, '1970-01-01T00:00:00.000Z')
})
