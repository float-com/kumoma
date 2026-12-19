/**
 * 用法：npm run migrate -- <导出目录> [--force]
 * 原稿只读。用 Markdown 语法树定位图片，只替换 URL，尽量保留原来的排版和代码。
 * 仅对自己有权迁移的文章及图片运行。下载失败会保留原链接、强制设为草稿并返回非零退出码。
 */
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { basename, join, resolve } from 'node:path'
import { parse, stringify } from 'yaml'
import { unified } from 'unified'
import remarkParse from 'remark-parse'

const md = unified().use(remarkParse)
const source = process.argv[2]
const force = process.argv.slice(3).includes('--force')
const target = resolve('src/content/blog')
const publicDir = resolve('public/images/blog')
const hosts = ['csdnimg.cn', 'csdn.net', 'csdnimg.com']
const formats = new Map([
  ['image/png', 'png'],
  ['image/jpeg', 'jpg'],
  ['image/gif', 'gif'],
  ['image/webp', 'webp'],
  ['image/avif', 'avif'],
  ['image/bmp', 'bmp'],
])
const maxBytes = 16 * 1024 * 1024
const hash = (text) => createHash('sha256').update(text).digest('hex').slice(0, 16)

function csdnURL(raw) {
  try {
    const url = new URL(raw.replace(/^\/\//, 'https://').replaceAll('&amp;', '&'))
    const valid = hosts.some((domain) => url.hostname === domain || url.hostname.endsWith('.' + domain))
    if (!valid || !['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.port)
      return
    url.protocol = 'https:'
    url.hash = ''
    return url.href
  } catch {
    return
  }
}

// 仅允许 CSDN 图床。手动校验重定向，省略 Referer，防止相同 URL 重复下载。
async function download(url, slug, redirects = 0) {
  const response = await fetch(url, {
    headers: { Accept: 'image/*' },
    referrerPolicy: 'no-referrer',
    redirect: 'manual',
    signal: AbortSignal.timeout(15000),
  })
  if (response.status >= 300 && response.status < 400 && redirects < 3) {
    const location = response.headers.get('location')
    const next = location && csdnURL(new URL(location, url).href)
    await response.body?.cancel()
    if (next) return download(next, slug, redirects + 1)
    throw Error('图床重定向地址不在允许范围')
  }
  if (!response.ok) throw Error('HTTP ' + response.status)
  const mime = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
  const ext = formats.get(mime)
  if (!ext) throw Error('非预期的图片类型 ' + mime)
  const chunks = []
  let length = 0
  for await (const chunk of response.body) {
    length += chunk.length
    if (length > maxBytes) throw Error('图片超过 16 MiB')
    chunks.push(chunk)
  }
  if (!length) throw Error('空图片')
  const file = hash(url) + '.' + ext
  await mkdir(join(publicDir, slug), { recursive: true })
  await writeFile(join(publicDir, slug, file), Buffer.concat(chunks))
  return `/images/blog/${slug}/${file}`
}

function walk(node, result = []) {
  result.push(node)
  for (const child of node.children || []) walk(child, result)
  return result
}

// 图片引用定义可能出现在正文之前。按源文件偏移量从后向前替换，可保持其他位置有效。
function images(nodes, body) {
  const refs = new Set(nodes.filter((n) => n.type === 'imageReference').map((n) => n.identifier))
  const list = []
  for (const node of nodes) {
    const start = node.position?.start.offset
    if (start == null) continue
    const raw = body.slice(start, node.position.end.offset)
    if (node.type === 'image' || (node.type === 'definition' && refs.has(node.identifier))) {
      const pos = raw.indexOf(
        node.url,
        node.type === 'image' ? raw.indexOf('](') + 2 : raw.indexOf(']:') + 2,
      )
      if (pos >= 0) list.push({ pos: start + pos, url: node.url })
    } else if (node.type === 'html') {
      for (const match of raw.matchAll(/<img\b[^>]*?\ssrc\s*=\s*(['"])(.*?)\1/gi)) {
        list.push({ pos: start + match.index + match[0].lastIndexOf(match[2]), url: match[2] })
      }
    }
  }
  return list.sort((a, b) => b.pos - a.pos)
}

async function convert(input) {
  const name = basename(input).replace(/\.md$/i, '')
  const slug =
    name
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[^a-z0-9\p{Script=Han}]+/gu, '-')
      .replace(/^-+|-+$/g, '') || 'post-' + hash(name)
  const file = join(target, slug + '.md')
  if (resolve(input) === file) throw Error('来源不能是目标文章本身')
  if (!force && (await stat(file).catch(() => null))) {
    console.log('跳过已有文章', slug)
    return
  }
  const original = (await readFile(input, 'utf8')).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  const front = original.match(/^---\s*?\n([\s\S]*?)\n---[ \t]*(?:\n|$)/)
  const data = (front && parse(front[1])) || {}
  let body = original.slice(front?.[0].length ?? 0).trim()
  const nodes = walk(md.parse(body))
  const heading = nodes.find((n) => n.type === 'heading' && n.depth === 1)
  const paragraph = nodes.find((n) => n.type === 'paragraph' && n.children.some((c) => c.type === 'text'))
  const text = (node) =>
    node
      ? walk(node)
          .filter((n) => n.type === 'text')
          .map((n) => n.value)
          .join('')
      : ''
  const fallbackDate = (await stat(input)).mtime
  const date = new Date(data.pubDate || data.date || fallbackDate)
  if (Number.isNaN(date.valueOf())) throw Error('发布日期无法识别')
  const tags = Array.isArray(data.tags) ? data.tags : String(data.tags || '').split(/[,，\s]+/)
  const meta = {
    title: String(data.title || text(heading) || name),
    pubDate: date.toISOString().slice(0, 10),
    ...(data.updatedDate && { updatedDate: data.updatedDate }),
    category: String(data.category || data.categories?.[0] || '技术笔记'),
    tags: tags.filter(Boolean).map(String),
    summary: String(data.summary || data.description || text(paragraph).slice(0, 110) || name),
    ...(data.cover && { cover: String(data.cover) }),
    migratedFrom: 'CSDN',
    ...(data.originalUrl && { originalUrl: data.originalUrl }),
    draft: data.draft === true,
  }
  const cache = new Map()
  async function local(raw) {
    const url = csdnURL(raw)
    if (!url) return raw
    if (!cache.has(url)) {
      try {
        cache.set(url, await download(url, slug))
      } catch (error) {
        console.error('图片下载失败', slug, new URL(url).pathname, error.message)
        meta.draft = true
        process.exitCode = 1
        cache.set(url, raw)
      }
    }
    return cache.get(url)
  }
  for (const { pos, url } of images(nodes, body)) {
    body = body.slice(0, pos) + (await local(url)) + body.slice(pos + url.length)
  }
  if (meta.cover) meta.cover = await local(meta.cover)
  // 页面模板会显示标题，仅删除开头与标题完全相同的一级标题。
  if (heading?.position.start.offset === 0 && text(heading) === meta.title)
    body = body.slice(heading.position.end.offset).trimStart()
  await writeFile(file, `---\n${stringify(meta)}---\n\n${body}\n`, { flag: force ? 'w' : 'wx' })
  console.log(meta.draft ? '已生成草稿' : '已导入', file)
}

if (!source || source === '--help') {
  console.log('用法：npm run migrate -- <CSDN Markdown 目录> [--force]')
  if (!source) process.exitCode = 1
} else {
  await mkdir(target, { recursive: true })
  const items = await readdir(resolve(source), { withFileTypes: true })
  for (const item of items.filter((f) => f.isFile() && /\.md$/i.test(f.name))) {
    try {
      await convert(resolve(source, item.name))
    } catch (error) {
      console.error(item.name, error.message)
      process.exitCode = 1
    }
  }
}
