// 构建后检查静态站内部链接和资源。在 CI 中也能执行，无需浏览器或联网。
import { readFile, readdir, stat } from 'node:fs/promises'
import { resolve, relative, sep } from 'node:path'

const root = resolve('dist')
const home = await readFile(resolve(root, 'index.html'), 'utf8')
const base = new URL(home.match(/<link rel="canonical" href="([^"]+)"/)?.[1] ?? 'https://kumoma.invalid/')
const paths = new Map()
const files = await readdir(root, { recursive: true })
const documents = files.filter((f) => /\.(html|css|svg)$/.test(f))
for (const file of files) {
  if (/(^|[\\/])(?:CODEX[^\\/]*_PROMPT\.md|backend|[^\\/]*\.db(?:-wal|-shm)?|\.env[^\\/]*)$/i.test(file)) {
    throw Error(`构建目录中有不应公开的文件 ${file}`)
  }
}
for (const pathname of [
  '/index.html',
  '/guestbook/',
  '/notes/',
  '/studio/',
  '/blog/read/',
  '/static-posts.json',
  '/rss.xml',
  '/sitemap-index.xml',
])
  paths.set(pathname, '站点入口')

for (const file of documents) {
  const body = await readFile(resolve(root, file), 'utf8')
  const page = new URL(file.split(sep).join('/'), base)
  const matcher = file.endsWith('.css')
    ? /url\(\s*["']?([^"'\s)]+)/g
    : /(?:\s(?:href|xlink:href|src|poster|component-url|renderer-url)|property="og:image" content)="([^"]+)"/g
  for (const [, raw] of body.matchAll(matcher)) {
    const url = new URL(raw, page)
    if (url.origin !== base.origin) continue
    const pathname = decodeURIComponent(url.pathname)
    if (!paths.has(pathname)) paths.set(pathname, file)
  }
}

const registry = JSON.parse(await readFile(resolve(root, 'static-posts.json'), 'utf8'))
for (const entry of registry) {
  if (!entry.slug || !entry.title || !Number.isFinite(Date.parse(entry.date)))
    throw Error('静态文章登记信息不完整')
  paths.set(`/blog/${entry.slug}/`, '静态文章登记')
}
let missing = 0
for (const [url, from] of paths) {
  let path = resolve(root, '.' + url)
  if (relative(root, path).startsWith('..')) throw Error('路径越界 ' + url)
  if ((await stat(path).catch(() => null))?.isDirectory()) path = resolve(path, 'index.html')
  const info = await stat(path).catch(() => null)
  if (!info?.isFile() || !info.size) {
    console.error(`缺少资源 ${url}，引用位置 ${from}`)
    missing++
  }
}
console.log(
  `检查了 ${documents.length} 个 HTML/CSS/SVG 文件、${paths.size} 个站内地址，缺失 ${missing} 个。`,
)
if (missing) process.exitCode = 1
