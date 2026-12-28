import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { copyFile, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { scanDocument } from '../scripts/static-audit.mjs'

test('同页 SVG 和开场模板的定义不能重名，风铃 8 片叶子共同引用专用形状', async () => {
  const base = new URL('https://test.invalid/')
  const sample = '<svg><g id="duplicate"></g></svg>'
  assert.throws(
    () => scanDocument('index.html', sample + '<template>' + sample + '</template>', base),
    /重复的 SVG ID/,
  )
  const sources = await Promise.all(
    ['layout/AmbientParticles', 'layout/ArrivalVeil', 'journal/WindChime'].map((name) =>
      readFile('src/components/' + name + '.astro', 'utf8'),
    ),
  )
  const ids = sources.flatMap((s) => [...s.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]))
  assert.equal(new Set(ids).size, ids.length)
  assert.ok(
    ids.includes('arrival-ginkgo-gold') &&
      ids.includes('windchime-ginkgo-fan') &&
      ids.includes('windchime-glass'),
  )
  assert.equal(sources[2].match(/href="#windchime-ginkgo-fan"/g).length, 8)
  for (const s of sources)
    for (const [, href] of s.matchAll(/(?:href="|url\()#([\w-]+)(?=["\)])/g))
      assert.ok(ids.includes(href), href)
})

test('两次指定 --site 构建，静态 RSS 的频道、条目和 GUID 随站点变化', async (t) => {
  await mkdir('.astro', { recursive: true })
  const parent = await realpath('.astro')
  const dir = await mkdtemp(join(parent, 'rss-check-'))
  t.after(async () => {
    const root = await realpath(dir)
    assert.equal(dirname(root), parent)
    await rm(root, { recursive: true, force: true })
  })
  for (const child of ['pages', 'lib', 'config']) await mkdir(join(dir, 'src', child), { recursive: true })
  await writeFile(join(dir, 'package.json'), '{"type":"module","private":true}')
  for (const file of ['src/pages/rss.xml.ts', 'src/config/site.ts']) await copyFile(file, join(dir, file))
  await writeFile(
    join(dir, 'src/lib/blog.ts'),
    `
    export async function posts(){return ['tea','second'].map(slug=>({
      slug,data:{title:slug,summary:'试读',pubDate:new Date('2026-01-02T00:30:00+08:00'),category:'开发',tags:[]}
    }))}
    export function postInfo(post){return {href:'/blog/'+post.slug+'/'}}
  `,
  )
  for (const origin of ['https://one.invalid', 'https://two.invalid']) {
    const result = spawnSync(
      process.execPath,
      [resolve('node_modules/astro/astro.js'), 'build', '--site', origin],
      {
        cwd: dir,
        encoding: 'utf8',
        timeout: 60000,
        env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' },
      },
    )
    assert.equal(result.status, 0, result.stdout + result.stderr)
    const xml = await readFile(join(dir, 'dist/rss.xml'), 'utf8')
    const links = [...xml.matchAll(/<link>(.*?)<\/link>/g)].map((m) => m[1])
    assert.deepEqual(links, [origin + '/', origin + '/blog/tea/', origin + '/blog/second/'])
    const ids = [...xml.matchAll(/<guid[^>]*>(.*?)<\/guid>/g)].map((m) => m[1])
    assert.deepEqual(ids, links.slice(1))
    assert.ok(xml.includes('Thu, 01 Jan 2026 16:30:00 GMT'))
  }
})

test('CodeMirror 的 gzip 预算以 160000 B 为界，超出 1 B 后进程必须失败', () => {
  for (const size of [160000, 160001]) {
    const code = `import {checkEditorBudget} from './scripts/static-audit.mjs';checkEditorBudget(${size})`
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8' })
    assert.equal(result.status, size === 160000 ? 0 : 1, result.stderr)
    if (size > 160000) assert.match(result.stderr, /CodeMirror 6.*160001 B.*预算/)
  }
})

test('部署模板避免缓存编辑器清单，备份超时与上传隔离规则保持一致', async () => {
  const template = (name) => readFile(new URL('../deploy/' + name, import.meta.url), 'utf8')
  const nginx = await template('nginx.conf.example')
  const caddy = await template('Caddyfile.example')
  assert.match(nginx, /location = \/studio\/editor-assets\.json\s*{[^}]*Cache-Control "no-store" always;/)
  const backup = nginx.match(/location = \/api\/studio\/backup\.zip\s*{([^}]*)}/)?.[1] ?? ''
  assert.match(backup, /proxy_pass http:\/\/127\.0\.0\.1:8000;/)
  assert.match(backup, /proxy_read_timeout 180s;/)
  assert.match(caddy, /header \/studio\/editor-assets\.json Cache-Control "no-store"/)
  assert.match(caddy, /handle_path \/uploads\/\*\s*{[^}]*Content-Security-Policy "default-src 'none'"/)
  assert.doesNotMatch(await template('kumoma-api.service.example'), /\r/)
})

if (process.platform === 'linux') {
  test('在临时 Linux 目录执行发布、连续换版和失败回滚，服务与 pip 均为测试替身', () => {
    execFileSync('python3', ['-B', resolve('tests/release-linux.py')], {
      timeout: 60_000,
    })
  })
}
