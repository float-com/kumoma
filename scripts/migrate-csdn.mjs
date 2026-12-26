/**
 * 用法：npm run migrate -- <单篇.md 或导出目录> [--dry-run] [--force]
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
const args = process.argv.slice(2)
const inputs = args.filter((arg) => !arg.startsWith('--'))
const source = inputs[0]
const force = args.includes('--force')
const dryRun = args.includes('--dry-run')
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

// 仅删除图床的处理参数，其他查询参数按原顺序、原编码保留。
function stripWatermark(url) {
  const clean = new URL(url)
  clean.hash = ''
  clean.search = clean.search
    .slice(1)
    .split('&')
    .filter((part) => {
      const [[name, value] = []] = new URLSearchParams(part)
      return name?.toLowerCase() !== 'x-oss-process' && !/watermark/i.test(name + '=' + value)
    })
    .join('&')
  return clean.href
}

class ImageUnavailable extends Error {}

async function migrateImage(url, slug) {
  const clean = stripWatermark(url)
  try {
    return await download(clean, slug)
  } catch (error) {
    if (url === clean || !(error instanceof ImageUnavailable)) throw error
    console.warn('原图不可用，回退原带参链接', new URL(url).pathname, error.message)
    return download(url, slug)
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
  const mime = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
  const ext = formats.get(mime)
  if (!response.ok || !ext || !response.body) {
    await response.body?.cancel()
    throw new ImageUnavailable(!response.ok ? 'HTTP ' + response.status : '非预期的图片类型 ' + mime)
  }
  const chunks = []
  let length = 0
  for await (const chunk of response.body) {
    length += chunk.length
    if (length > maxBytes) throw Error('图片超过 16 MiB')
    chunks.push(chunk)
  }
  if (!length) throw new ImageUnavailable('空图片')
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
      // remark 会解码实体。按源文本的长度替换，避免把 &amp; 的尾部留在新链接中。
      const offset = node.type === 'image' ? raw.indexOf('](') + 2 : raw.indexOf(']:') + 2
      for (const url of [node.url, node.url.replaceAll('&', '&amp;')]) {
        const pos = raw.indexOf(url, offset)
        if (pos < 0) continue
        list.push({ pos: start + pos, url })
        break
      }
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
  if (!dryRun && resolve(input) === file) throw Error('来源不能是目标文章本身')
  if (!dryRun && !force && (await stat(file).catch(() => null))) {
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
    category: String(
      data.category ||
        (Array.isArray(data.categories) ? data.categories[0] : data.categories) ||
        '技术笔记',
    ),
    tags: tags.filter(Boolean).map(String),
    summary: String(data.summary || data.description || text(paragraph).slice(0, 110) || name),
    ...(data.cover && { cover: String(data.cover) }),
    migratedFrom: 'CSDN',
    ...(data.originalUrl && { originalUrl: data.originalUrl }),
    draft: data.draft === true,
  }
  const pictures = images(nodes, body)
  if (dryRun) {
    const urls = pictures.map(({ url }) => url).reverse()
    if (meta.cover) urls.push(meta.cover)
    console.log('[试跑] Slug', slug, '· 标题', meta.title)
    console.log('分类', meta.category, '· 标签', meta.tags.join('、') || '无', '· 日期', meta.pubDate)
    console.log('图片总数', urls.length, '（含封面）')
    urls.forEach((raw, i) => {
      const url = csdnURL(raw)
      console.log(i + 1, '原始链接', raw, '→ 去水印后', url ? stripWatermark(url) : raw)
    })
    return
  }
  const cache = new Map()
  async function local(raw) {
    const url = csdnURL(raw)
    if (!url) return raw
    if (!cache.has(url)) {
      try {
        cache.set(url, await migrateImage(url, slug))
      } catch (error) {
        console.error('图片下载失败', slug, new URL(url).pathname, error.message)
        meta.draft = true
        process.exitCode = 1
        cache.set(url, raw)
      }
    }
    return cache.get(url)
  }
  for (const { pos, url } of pictures) {
    body = body.slice(0, pos) + (await local(url)) + body.slice(pos + url.length)
  }
  if (meta.cover) meta.cover = await local(meta.cover)
  // 页面模板会显示标题，仅删除开头与标题完全相同的一级标题。
  if (heading?.position.start.offset === 0 && text(heading) === meta.title)
    body = body.slice(heading.position.end.offset).trimStart()
  await writeFile(file, `---\n${stringify(meta)}---\n\n${body}\n`, { flag: force ? 'w' : 'wx' })
  console.log(meta.draft ? '已生成草稿' : '已导入', file)
}

if (
  args.includes('--help') ||
  inputs.length !== 1 ||
  args.some((a) => a.startsWith('--') && !['--force', '--dry-run'].includes(a))
) {
  console.log('用法：npm run migrate -- <单篇.md 或导出目录> [--dry-run] [--force]')
  if (!args.includes('--help')) process.exitCode = 1
} else {
  try {
    const path = resolve(source)
    const info = await stat(path)
    const files = info.isDirectory()
      ? (await readdir(path, { withFileTypes: true }))
          .filter((f) => f.isFile() && /\.md$/i.test(f.name))
          .map((f) => join(path, f.name))
      : info.isFile() && /\.md$/i.test(path)
        ? [path]
        : []
    if (!files.length) throw Error('未找到 .md 文件，请检查导出路径')
    if (!dryRun) await mkdir(target, { recursive: true })
    for (const file of files) {
      try {
        await convert(file)
      } catch (error) {
        console.error(basename(file), error.message)
        process.exitCode = 1
      }
    }
  } catch (error) {
    console.error('无法迁移', error.message)
    process.exitCode = 1
  }
}
