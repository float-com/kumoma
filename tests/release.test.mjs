import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { copyFile, mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { hasAsset, linkedChunks, scanDocument } from '../scripts/static-audit.mjs'

test('个人站巡检对齐本地记录、发布清单和 canonical，拒绝占位来源', async () => {
  const { checkSiteOrigin } = await import('../scripts/static-audit.mjs')
  const target = { mode: 'personal', origin: 'https://pilot.kumoma.test' }
  assert.equal(checkSiteOrigin(target, target, target.origin + '/').origin, target.origin)
  const allowed = { ...target, origin: 'https://notexample.org' }
  assert.equal(checkSiteOrigin(allowed, allowed, allowed.origin + '/').origin, allowed.origin)
  for (const origin of [
    'https://example.com', 'https://www.example.com', 'https://example.com.',
    'https://example.org', 'https://www.example.net', 'https://your-domain.example',
    'ftp://host.test', 'https://host.test/sub',
  ]) {
    const meta = { ...target, origin }
    assert.throws(() => checkSiteOrigin(meta, meta, origin + '/'))
  }
  for (const other of [{ ...target, mode: 'demo' }, { ...target, origin: 'https://other.test' }])
    assert.throws(() => checkSiteOrigin(target, other, target.origin + '/'))
  assert.throws(() => checkSiteOrigin(target, target, 'https://other.test/'))
  assert.throws(() => checkSiteOrigin(target, target, undefined))
  const demo = { mode: 'demo', origin: 'https://example.com' }
  assert.equal(checkSiteOrigin(demo, demo, demo.origin + '/').origin, demo.origin)
})

test('静态巡检拒绝可点击空链接，保留无 href 的具名锚和有效片段', () => {
  const base = new URL('https://pilot.kumoma.test/')
  for (const href of ['', '  ', '&#32;'])
    assert.throws(() => scanDocument('about/index.html', '<a href="' + href + '">源码</a>', base), /空链接/)
  assert.doesNotThrow(() => scanDocument('index.html', '<a id="top"></a><a href="#top">顶部</a>', base))
})

test('巡检 srcset 与响应式预加载的全部本地候选，保留 URL 中的逗号', () => {
  const page = `
    <link rel="preload" as="image" imagesrcset="/images/hero.webp 800w, /images/wide.webp 1600w">
    <picture>
      <source srcset="data:image/webp;base64,UklGRg== 1x, /images/tea,gold.webp 2x">
      <img srcset="small.webp, ../large.webp 2x, https://external.test/x.webp 3x">
    </picture>
  `
  const { references } = scanDocument('blog/index.html', page, new URL('https://test.invalid/'))
  assert.deepEqual([...references.keys()], [
    '/images/hero.webp', '/images/wide.webp', '/images/tea,gold.webp', '/blog/small.webp', '/large.webp',
  ])
})

test('巡检按磁盘大小写校验可达静态和动态分块，覆盖循环引用与空文件', async (t) => {
  const graph = {
    'main.js': { imports: ['shared.js'], dynamic: [] },
    'shared.js': { imports: ['main.js'], dynamic: ['markdown.js'] },
    'markdown.js': { imports: [], dynamic: ['mermaid.js'] },
    'mermaid.js': { imports: [], dynamic: [] },
    'unused.js': { imports: [], dynamic: [] },
  }
  const page = '<script type="module" src="/main.js"></script>'
  assert.deepEqual([...linkedChunks(graph, page, false)], ['main.js', 'shared.js'])
  const linked = linkedChunks(graph, page)
  assert.deepEqual([...linked], ['main.js', 'shared.js', 'markdown.js', 'mermaid.js'])
  delete graph['mermaid.js']
  assert.throws(() => linkedChunks(graph, page), /缺少可达分块 mermaid.js/)

  const root = await mkdtemp(join(tmpdir(), 'kumoma-dist-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  await mkdir(join(root, 'Blog'))
  await writeFile(join(root, 'Blog', 'index.html'), 'page')
  for (const name of ['main.js', 'shared.js', 'Markdown.js']) await writeFile(join(root, name), 'ok')
  await writeFile(join(root, 'empty.js'), '')
  const names = new Set(await readdir(root, { recursive: true }))
  const check = (link) => hasAsset(root, names, '/' + link)
  assert.deepEqual(await Promise.all([...linked].map(check)), [true, true, false, false])
  assert.equal(await check('Blog/'), true)
  assert.equal(await check('blog/'), false)
  assert.equal(await check('empty.js'), false)
  await assert.rejects(check('../outside'), /路径越界/)
})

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
  for (const file of ['src/pages/rss.xml.ts', 'src/config/site.ts', 'src/config/mode.ts']) await copyFile(file, join(dir, file))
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

test('M4 两套入口均限制写作台与 PDF，Nginx 自定义响应头的子块不丢安全头', async () => {
  const nginx = await readFile('deploy/nginx.conf.example', 'utf8')
  const caddy = await readFile('deploy/Caddyfile.example', 'utf8')
  for (const config of [nginx, caddy]) {
    assert.match(config, /Content-Security-Policy-Report-Only /)
    assert.match(config, /Strict-Transport-Security "max-age=\d+"/)
    assert.match(config, /Referrer-Policy strict-origin-when-cross-origin/)
    assert.match(config, /Referrer-Policy no-referrer/)
    assert.match(config, /X-Frame-Options DENY/)
    assert.match(config, /X-Content-Type-Options nosniff/)
    assert.match(config, /Content-Security-Policy "sandbox"/)
  }
  assert.match(nginx, /~\^\/studio\(\/\|\$\) no-referrer;/)
  assert.match(nginx, /~\^\/studio\(\/\|\$\) DENY;/)
  assert.match(nginx, /Content-Disposition \$kumoma_download always;/)
  for (const [, body] of nginx.matchAll(/location [^{]+\{([^{}]*add_header[^{}]*)}/g))
    for (const header of ['Strict-Transport-Security', 'X-Content-Type-Options', 'Referrer-Policy'])
      assert.match(body, new RegExp('add_header ' + header + ' .* always;'))
  assert.match(caddy, /@studio path \/studio \/studio\/\*/)
  assert.match(caddy, /header @pdf Content-Disposition attachment/)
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
  const csp = "default-src 'none'; img-src 'self'; media-src 'self'; object-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'self'"
  for (const scope of [caddy.match(/handle_path \/uploads\/\*\s*{([^}]*)}/)?.[1],
                       nginx.match(/location \^~ \/uploads\/\s*{([^}]*)}/)?.[1]])
    assert.equal(scope?.match(/Content-Security-Policy "([^"]*)"/)?.[1], csp)
  assert.doesNotMatch(await template('kumoma-api.service.example'), /\r/)
})

if (process.platform === 'linux') {
  test('在临时 Linux 目录执行发布、连续换版和失败回滚，服务与 pip 均为测试替身', () => {
    execFileSync('python3', ['-B', resolve('tests/release-linux.py')], {
      timeout: 60_000,
    })
  })
}
