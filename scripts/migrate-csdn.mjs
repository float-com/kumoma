/**
 * 用法：npm run migrate -- <单篇.md 或导出目录> [--dry-run] [--force]
 * 原稿只读。用 Markdown 语法树定位图片，只替换 URL，尽量保留原来的排版和代码。
 * 仅对自己有权迁移的文章及图片运行。下载失败会保留原链接、强制设为草稿并返回非零退出码。
 */
import { link, mkdir, readFile, readdir, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { statSync } from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import { basename, join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { parse, stringify } from 'yaml'
import { unified } from 'unified'
import remarkParse from 'remark-parse'
import { parse as tokenize, postprocess, preprocess } from 'micromark'
import { parseFragment } from 'parse5'
import { staticSlug, validArticleUrl } from '../src/lib/articles.ts'
import { siteInstant, siteDate } from '../src/lib/siteDate.ts'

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
    await response.body?.cancel()
    const next = location && csdnURL(new URL(location, url).href)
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

// 使用 remark-parse 的底层分词器给出的目的地址区间，而非在整段原文里搜索同名 URL。
// 图注内的链接先出现，图片自己的目的地址最后出现。尖括号和标题留在原位。
function images(nodes, body) {
  const refs = new Set(nodes.filter((n) => n.type === 'imageReference').map((n) => n.identifier))
  const targets = new Map()
  const list = []
  for (const node of nodes) {
    const start = node.position?.start.offset
    if (start == null) continue
    if (node.type === 'image' || (node.type === 'definition' && refs.has(node.identifier))) {
      targets.set(start, node)
    } else if (node.type === 'html' || node.type === 'text') {
      // CommonMark 有时会把未加引号的 src 当作普通文本。仅检查原文标签，跳过代码与转义。
      const raw = body.slice(start, node.position.end.offset)
      if (!/<img\b/i.test(raw)) continue
      const html = parseFragment(raw, { sourceCodeLocationInfo: true })
      for (const element of walkHTML(html)) {
        const range = element.sourceCodeLocation?.attrs?.src
        if (element.tagName !== 'img' || !range) continue
        const before = raw.slice(0, element.sourceCodeLocation.startOffset)
        if ((before.match(/\\+$/)?.[0].length ?? 0) % 2) continue
        const attribute = raw.slice(range.startOffset, range.endOffset)
        const prefix = attribute.match(/^src\s*=\s*["']?/i)?.[0]
        if (!prefix) continue
        const pos = start + range.startOffset + prefix.length
        const end = start + range.endOffset - (/["']$/.test(prefix) ? 1 : 0)
        const url = element.attrs.find((a) => a.name === 'src')?.value
        if (url) list.push({ pos, end, url })
      }
    }
  }
  if (targets.size) {
    const tokens = postprocess(
      tokenize()
        .document()
        .write(preprocess()(body, 'utf8', true)),
    )
    const stack = []
    for (const [event, token] of tokens) {
      if (token.type === 'image' || token.type === 'definition') {
        if (event === 'enter') stack.push({ node: targets.get(token.start.offset) })
        else {
          const { node, destination } = stack.pop()
          if (node?.url && destination)
            list.push({ pos: destination.start.offset, end: destination.end.offset, url: node.url })
        }
      } else if (
        event === 'enter' &&
        stack.length &&
        ['resourceDestinationString', 'definitionDestinationString'].includes(token.type)
      ) {
        stack.at(-1).destination = token
      }
    }
  }
  return list.sort((a, b) => b.pos - a.pos)
}

function* walkHTML(node) {
  yield node
  for (const child of node.childNodes || []) yield* walkHTML(child)
}

function destination(input, seen) {
  const name = basename(input).replace(/\.md$/i, '')
  let slug =
    name
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[^a-z0-9\p{Script=Han}]+/gu, '-')
      .replace(/^-+|-+$/g, '') || 'post-' + hash(name)
  // 超长名字始终使用稳定后缀，单篇/批量、不同遍历顺序结果一致。兼顾 Linux 单文件名字节上限。
  if (Array.from(slug).length > 96 || Buffer.byteLength(slug + '.md') > 255) {
    const head = Array.from(slug).slice(0, 79)
    while (Buffer.byteLength(head.join('')) > 235) head.pop()
    slug = head.join('').replace(/-+$/, '') + '-' + hash(name)
  }
  staticSlug(slug, basename(input), seen)
  const file = join(target, slug + '.md')
  const origin = statSync(input, { bigint: true })
  const existing = statSync(file, { bigint: true, throwIfNoEntry: false })
  const normalize = (path) => (process.platform === 'win32' ? resolve(path).toLowerCase() : resolve(path))
  if (
    !dryRun &&
    (normalize(input) === normalize(file) ||
      (existing && existing.dev === origin.dev && existing.ino === origin.ino))
  )
    throw Error(basename(input) + ' 的来源不能是目标文章本身')
  return { input, name, file, slug, existing }
}

function articleDate(value, field) {
  if (!(typeof value === 'string' || typeof value === 'number' || value instanceof Date))
    throw Error(field + ' 日期无法识别')
  const date = siteInstant(value)
  const day = typeof value === 'string' && value.match(/^\d{4}-\d\d-\d\d/)?.[0]
  if (!Number.isFinite(date.valueOf()) || (day && new Date(day).toISOString().slice(0, 10) !== day))
    throw Error(field + ' 日期无法识别')
  // 纯日期保留日历语义。含时分的原稿保留完整 UTC 时间，供静态 RSS 使用。
  return day && value === day ? day : date.toISOString()
}

// Windows 可能短暂占用刚生成的目标。只重试原子替换，始终不先删除已有文章。
async function replaceArticle(temp, file) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await rename(temp, file)
    } catch (error) {
      const busy =
        error.code === 'EBUSY' || (process.platform === 'win32' && ['EPERM', 'EACCES'].includes(error.code))
      if (!busy || attempt >= 5) throw error
      await delay(25 * 2 ** attempt)
    }
  }
}

// 静态站的图片目录始终公开。必须在处理正文和封面之前检查所有显式权限字段。
function requirePublic(data) {
  for (const [field, value] of Object.entries(data)) {
    const key = field.replaceAll(/[\s_-]+/g, '').toLowerCase()
    let allowed = true
    if (key === 'status') allowed = value === 'published'
    else if (['visibility', 'sourcevisibility', 'access', 'csdnreadtype', 'readtype'].includes(key))
      allowed = value === 'public'
    else if (key === 'csdnstatus') allowed = value === '1' || value === 1
    else if (['draft', 'isdraft', 'private', 'isprivate', 'vip', 'isvip', 'membersonly', 'restricted'].includes(key))
      allowed = value === false
    else if (['hidden', 'ishidden', 'unlisted'].includes(key)) allowed = value === false
    else if (['public', 'ispublic', 'visible', 'isvisible', 'published', 'ispublished', 'listed'].includes(key))
      allowed = value === true
    if (!allowed) throw Error('拒绝公开迁移，' + field + ' 标记为受限或无法确认公开')
  }
}

async function convert({ input, name, file, slug, existing }) {
  if (!dryRun && !force && existing) {
    console.log('跳过已有文章', slug)
    return
  }
  const original = (await readFile(input, 'utf8')).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  // 导出器可能在文件头之前留下空行，不能把这类权限标记误当普通正文。
  const front = original.match(/^\s*---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/)
  if (!front && /^\s*---[ \t]*\n/.test(original)) throw Error('YAML 文件头缺少结束分隔线')
  const data = front ? parse(front[1], { merge: true }) : {}
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error('YAML 文件头必须是对象')
  requirePublic(data)
  const updated = data.updatedDate === undefined ? null : articleDate(data.updatedDate, 'updatedDate')
  if (
    data.originalUrl !== undefined &&
    (typeof data.originalUrl !== 'string' ||
      !/^https?:\/\//i.test(data.originalUrl) ||
      !validArticleUrl(data.originalUrl))
  )
    throw Error('originalUrl 必须是合法的 HTTP(S) 原文地址')
  let body = original
    .slice(front?.[0].length ?? 0)
    .replace(/^(?:[ \t]*\n)+/, '')
    .replace(/\n+$/, '')
  const withTitle = body
  const nodes = walk(md.parse(withTitle))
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
  const date = articleDate(data.pubDate ?? data.date ?? fallbackDate, 'pubDate')
  const tags = Array.isArray(data.tags) ? data.tags : String(data.tags ?? '').split(/[,，\s]+/)
  const meta = {
    title: String(data.title ?? '').trim() || text(heading).trim() || name,
    pubDate: date,
    ...(updated && { updatedDate: updated }),
    category:
      String(data.category ?? '') ||
      String((Array.isArray(data.categories) ? data.categories[0] : data.categories) ?? '') ||
      '技术笔记',
    tags: tags.map((tag) => String(tag ?? '')).filter(Boolean),
    summary:
      String(data.summary ?? '') ||
      String(data.description ?? '') ||
      Array.from(text(paragraph)).slice(0, 110).join('') ||
      name,
    ...(data.cover && { cover: String(data.cover) }),
    migratedFrom: 'CSDN',
    ...(data.originalUrl && { originalUrl: data.originalUrl }),
    draft: false,
  }
  // 标题内也可能有图。先移除重复 H1，再以剩余正文为坐标系，保留段首缩进。
  if (heading && !body.slice(0, heading.position.start.offset).trim() && text(heading).trim() === meta.title)
    body = body.slice(heading.position.end.offset).replace(/^(?:[ \t]*\n)+/, '')
  const hadBody = !!body.trim()
  const pictures = images(body === withTitle ? nodes : walk(md.parse(body)), body)
  if (dryRun) {
    const urls = pictures.map(({ url }) => url).reverse()
    if (meta.cover) urls.push(meta.cover)
    console.log('[试跑] Slug', slug, '· 标题', meta.title)
    console.log(
      '分类',
      meta.category,
      '· 标签',
      meta.tags.join('、') || '无',
      '· 日期',
      siteDate(meta.pubDate),
    )
    console.log('图片总数', urls.length, '（含封面）')
    urls.forEach((raw, i) => {
      const url = csdnURL(raw)
      console.log(i + 1, '原始链接', raw, '→ 去水印后', url ? stripWatermark(url) : raw)
    })
    return
  }
  let failed = false
  const cache = new Map()
  async function local(raw) {
    const url = csdnURL(raw)
    if (!url) return raw
    if (!cache.has(url)) {
      try {
        cache.set(url, await migrateImage(url, slug))
      } catch (error) {
        console.error('图片下载失败', slug, new URL(url).pathname, error.message)
        failed = true
        meta.draft = true
        process.exitCode = 1
        cache.set(url, raw)
      }
    }
    return cache.get(url)
  }
  let boundary = body.length
  for (const { pos, end, url } of pictures) {
    if (pos < 0 || end <= pos || end > boundary) throw Error('图片地址位置无效，保留原文')
    boundary = pos
    const replacement = await local(url)
    if (replacement !== url) body = body.slice(0, pos) + replacement + body.slice(end)
  }
  if (meta.cover) meta.cover = await local(meta.cover)
  if (hadBody && !body.trim()) throw Error('图片迁移后正文意外为空，已停止写入')
  // 首次下载失败仍可检查草稿。已有目标只在完整成功且显式 --force 时替换。
  const temp = join(target, '.' + randomUUID() + '.tmp')
  try {
    // PyYAML 使用 YAML 1.1，显式引用 ON、no 等可能被自动转为布尔值的字符串。
    const header = stringify(meta, { compat: 'yaml-1.1' })
    await writeFile(temp, `---\n${header}---\n\n${body}\n`, { flag: 'wx' })
    if (force && !failed) await replaceArticle(temp, file)
    else await link(temp, file)
  } finally {
    await unlink(temp).catch((error) => {
      if (error.code !== 'ENOENT') throw error
    })
  }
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
    const seen = new Set()
    const jobs = files.map((file) => destination(file, seen))
    if (!dryRun) await mkdir(target, { recursive: true })
    for (const job of jobs) {
      try {
        await convert(job)
      } catch (error) {
        console.error(basename(job.input), error.message)
        process.exitCode = 1
      }
    }
  } catch (error) {
    console.error('无法迁移', error.message)
    process.exitCode = 1
  }
}
