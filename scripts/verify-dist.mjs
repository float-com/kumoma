// 构建后检查静态站内部链接和资源。在 CI 中也能执行，无需浏览器或联网。
import { readFile, readdir, stat } from 'node:fs/promises'
import { resolve, relative, sep } from 'node:path'

const root = resolve('dist')
const base = new URL('https://atelier.invalid/')
const paths = new Map()
const documents = (await readdir(root, { recursive: true })).filter((f) => /\.(html|css)$/.test(f))
for (const pathname of ['/index.html', '/rss.xml', '/sitemap-index.xml']) paths.set(pathname, '站点入口')

for (const file of documents) {
  const body = await readFile(resolve(root, file), 'utf8')
  const page = new URL(file.split(sep).join('/'), base)
  const matcher = file.endsWith('.html')
    ? /\s(?:href|src|poster|component-url|renderer-url)="([^"]+)"/g
    : /url\(\s*["']?([^"'\s)]+)/g
  for (const [, raw] of body.matchAll(matcher)) {
    const url = new URL(raw, page)
    if (url.origin !== base.origin) continue
    const pathname = decodeURIComponent(url.pathname)
    if (!paths.has(pathname)) paths.set(pathname, file)
  }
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
console.log(`检查了 ${documents.length} 个 HTML/CSS 文件、${paths.size} 个站内地址，缺失 ${missing} 个。`)
if (missing) process.exitCode = 1
