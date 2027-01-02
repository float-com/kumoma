// 使用 Astro 已安装的 HTML 解析器。只巡检真实属性，避免把 Markdown / 脚本文本当成标签。
import { parse, parseFragment } from 'parse5'
import { stat } from 'node:fs/promises'
import { relative, resolve } from 'node:path'
import { staticSlug } from '../src/lib/articles.ts'

export function checkSiteOrigin(metadata, shipped, canonical) {
  const { mode, origin } = metadata
  if (shipped?.mode !== mode || shipped?.origin !== origin)
    throw Error('dist/kumoma-mode.json 与本次构建不一致')
  const url = new URL(canonical)
  if (!/^https?:$/.test(url.protocol) || url.origin !== origin || url.href !== origin + '/')
    throw Error('首页 canonical 与发布根地址不一致')
  if (mode === 'personal' && /(^|\.)example(?:\.(?:com|org|net))?\.*$/i.test(url.hostname))
    throw Error('personal 请设置 PUBLIC_KUMOMA_SITE_URL，不能发布 example.com 等占位域名')
  return url
}

const assets = new Set(['href', 'src', 'poster', 'component-url', 'renderer-url'])

// 候选 URL 读到空白为止，不能直接按逗号分割 data: URI 和带逗号的文件名。
function* srcsetCandidates(raw) {
  const token = /[^,\s]\S*/g
  let match
  while ((match = token.exec(raw))) {
    const url = match[0]
    yield url.replace(/,+$/, '')
    if (url.endsWith(',')) continue
    const comma = raw.indexOf(',', token.lastIndex)
    if (comma < 0) break
    token.lastIndex = comma + 1
  }
}

export function scanDocument(file, body, base) {
  const references = new Map()
  const articles = []
  const anchors = new Set()
  const svgIds = new Set()
  const page = new URL(file.replaceAll('\\', '/'), base)
  function add(raw, attribute) {
    if (!raw) return
    const source = `${file} · ${attribute}="${raw}"`
    try {
      const url = new URL(raw, page)
      if (url.origin !== base.origin) return
      const pathname = decodeURIComponent(url.pathname)
      if (pathname.includes('\0')) throw new URIError('地址包含空字符')
      references.set(pathname, source)
    } catch (error) {
      if (!(error instanceof TypeError || error instanceof URIError)) throw error
      throw Error('资源地址无效 ' + source, { cause: error })
    }
  }
  function css(raw) {
    for (const [, url] of raw.matchAll(/url\(\s*["']?([^"'\s)]+)/gi)) add(url, 'url()')
  }
  function visit(node) {
    const attrs = node.attrs ?? []
    const property = attrs.find((attr) => attr.name === 'property')?.value
    for (const { name, value } of attrs) {
      if (name === 'id' && node.namespaceURI === 'http://www.w3.org/2000/svg' && value) {
        if (svgIds.has(value)) throw Error(file + ' 存在重复的 SVG ID #' + value)
        svgIds.add(value)
      }
      if (assets.has(name) || (name === 'content' && property === 'og:image')) add(value, name)
      if (name === 'srcset' || name === 'imagesrcset') {
        for (const url of srcsetCandidates(value)) add(url, name)
      }
      if (name === 'href' && node.tagName === 'a') {
        if (!value.trim()) throw Error(file + ' 存在空链接')
        anchors.add(value)
      }
      if (name === 'style') css(value)
      if (name === 'data-static-post') {
        if (!node.childNodes.some((child) => child.tagName || child.value?.trim()))
          throw Error(file + ' 对应的静态文章正文为空')
        articles.push(value)
      }
    }
    if (['pre', 'code', 'script'].includes(node.tagName)) return
    if (node.tagName === 'style') for (const child of node.childNodes) css(child.value ?? '')
    for (const child of node.childNodes ?? []) visit(child)
    if (node.content) visit(node.content)
  }
  if (file.endsWith('.css')) css(body)
  else visit(file.endsWith('.svg') ? parseFragment(body) : parse(body))
  return { references, articles, anchors }
}

export function checkRegistry(registry, generated) {
  if (!Array.isArray(registry)) throw Error('static-posts.json 必须是文章数组')
  const seen = new Set()
  for (const [i, entry] of registry.entries()) {
    const source = 'static-posts.json[' + i + ']'
    staticSlug(entry?.slug, source, seen)
    if (
      typeof entry.title !== 'string' ||
      !entry.title.trim() ||
      typeof entry.date !== 'string' ||
      !Number.isFinite(Date.parse(entry.date))
    )
      throw Error(source + ' 静态文章登记信息不完整')
  }
  for (const id of seen) {
    const file = `blog/${id}/index.html`
    const actual = generated.get(file)
    if (!actual || actual.length !== 1 || actual[0] !== id)
      throw Error('static-posts.json 未找到匹配的静态正文页 ' + file)
  }
  for (const [file, ids] of generated) {
    for (const id of ids) {
      if (!seen.has(id) || file !== `blog/${id}/index.html`)
        throw Error(file + ' 的正文与 static-posts.json 不一致')
    }
  }
  return seen
}

// 从最终 HTML 的入口（含 Astro islands、预加载和内联模块）追踪静态及动态依赖。
export function linkedChunks(graph, html, dynamic = true) {
  const pending = Object.keys(graph).filter((file) => html.includes('/' + file))
  const linked = new Set()
  while (pending.length) {
    const file = pending.pop()
    if (linked.has(file)) continue
    if (!Object.hasOwn(graph, file)) throw Error('构建清单缺少可达分块 ' + file)
    linked.add(file)
    pending.push(...graph[file].imports)
    if (dynamic) pending.push(...graph[file].dynamic)
  }
  return linked
}

export async function hasAsset(root, actualNames, url) {
  let path = resolve(root, '.' + url)
  if (relative(root, path).startsWith('..')) throw Error('路径越界 ' + url)
  let info = await stat(path).catch(() => null)
  if (info?.isDirectory()) {
    path = resolve(path, 'index.html')
    info = await stat(path).catch(() => null)
  }
  // Windows 的 stat 对大小写不敏感，须再与目录枚举出的真实拼写逐级匹配。
  return actualNames.has(relative(root, path)) && !!info?.isFile() && info.size > 0
}

// 延用项目的十进制体积预算，160 KB = 160,000 B。按实际分块独立 gzip 后求和。
export function checkEditorBudget(gzipBytes) {
  if (!Number.isSafeInteger(gzipBytes) || gzipBytes < 1 || gzipBytes > 160_000)
    throw Error(`CodeMirror 6 的 gzip 合计 ${gzipBytes} B 未通过 160,000 B 预算检查`)
}
