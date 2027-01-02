// 构建后检查静态站内部链接和资源。在 CI 中也能执行，无需浏览器或联网。
import { readFile, readdir } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'
import { resolve, sep } from 'node:path'
import { checkBlogTree } from '../src/lib/staticBlog.ts'
import { checkEditorBudget, checkRegistry, checkSiteOrigin, hasAsset, linkedChunks, scanDocument } from './static-audit.mjs'
import { navigation } from '../src/config/site.ts'
import { columnCovers } from '../src/config/columnCovers.ts'
import { parseKumomaMode } from '../src/config/mode.ts'
import { navigationEntries } from '../src/lib/searchIndex.ts'
import { resume } from '../src/config/resume.ts'
import { resumePdf } from '../src/lib/resume.ts'
import { footerSheets } from '../src/lib/footerSprites.ts'

const metadata = JSON.parse(await readFile('.astro/kumoma-mode.json', 'utf8'))
if (typeof metadata?.mode !== 'string') throw Error('构建缺少站点模式，请重新构建')
const mode = parseKumomaMode(metadata.mode)
if (process.env.PUBLIC_KUMOMA_MODE !== undefined && process.env.PUBLIC_KUMOMA_MODE !== mode)
  throw Error('指定的站点模式与最近一次构建不符')
console.log('构建模式 ' + mode)
const personal = mode === 'personal'
checkBlogTree('src/content/blog')
const generated = new Map()
const root = resolve('dist')
const home = await readFile(resolve(root, 'index.html'), 'utf8')
const canonical = home.match(/<link rel="canonical" href="([^"]+)"/)?.[1]
const shipped = JSON.parse(await readFile(resolve(root, 'kumoma-mode.json'), 'utf8'))
const base = checkSiteOrigin(metadata, shipped, canonical)
console.log('发布根地址 ' + base.origin)
const paths = new Map()
const files = await readdir(root, { recursive: true })
const actualNames = new Set(files)
const documents = files.filter((f) => /\.(html|css|svg)$/.test(f))
if (personal) {
  for (const name of files) {
    const path = name.split(sep).join('/')
    if (/^(blog|works)\/.+\.html$/.test(path) &&
      !['blog/index.html', 'blog/read/index.html', 'works/index.html', 'works/view/index.html'].includes(path))
      throw Error('个人站不应生成静态详情页 ' + path)
    if (path === 'files/resume.pdf') throw Error('个人站不应包含默认简历附件')
    if (!/\.(html|js|json|xml)$/.test(path) || path.startsWith('demos/')) continue
    const body = await readFile(resolve(root, name), 'utf8')
    const found = body.match(/示例大学|蓝桥杯 · C\+\+ 组|校园程序设计竞赛|杭州 · 可远程|kumoma_guest|kumoma-demo|hello@example\.com|茶笺手账|墨迹搬运工|像素匣|Rust 节点实验|ginkgo-breeze|秋日背包图标|云隙对话界面|独立游戏原型迭代中|\/files\/resume\.pdf/)
    if (found) throw Error('个人站残留示例数据 ' + path + ' · ' + found[0])
  }
}
for (const file of files) {
  if (/(^|[\\/])(?:CODEX[^\\/]*_PROMPT\.md|backend|[^\\/]*\.db(?:-wal|-shm)?|\.env[^\\/]*)$/i.test(file)) {
    throw Error(`构建目录中有不应公开的文件 ${file}`)
  }
}
for (const pathname of [
  '/index.html',
  '/demos/xiaohutao/index.html',
  '/guestbook/',
  '/notes/',
  '/studio/',
  '/blog/read/',
  '/works/view/',
  '/static-posts.json',
  '/search-index.json',
  '/rss.xml',
  '/rss/',
  '/resume/',
  '/sitemap-index.xml',
])
  paths.set(pathname, '站点入口')

// 开场只能出现在首页。同步脚本和惰性模板必须先于首页正文，避免首帧闪现。
const arrival = home.match(/<template\b[^>]*id="arrival-template"[^>]*>[\s\S]*?<\/template>/)?.[0]
if (
  !home.split('</head>')[0].includes('kumoma-arrival') ||
  !arrival ||
  home.indexOf(arrival) > home.indexOf('<header') ||
  !/<button\b[^>]*id="arrival-veil"[^>]*data-music-control/.test(arrival) ||
  !arrival.includes('arrival-door') ||
  !arrival.includes('arrival-silk') ||
  (arrival.match(/<use\b[^>]*href="#arrival-ginkgo"/g) || []).length < 3
)
  throw Error('首页开场的首帧标记、跳过按钮或银杏图层不完整')

// 入口和静默态必须存在于静态 HTML，避免依赖 React 加载后才生效。
for (const [, href] of navigation) paths.set(href, '主导航')
if (columnCovers.length !== 15 || new Set(columnCovers.map(({ id }) => id)).size !== 15)
  throw Error('Kumo 封面库必须登记 15 个独立场景')
let coverBytes = 0
for (const { id, src } of columnCovers) {
  if (src !== `/images/columns/kumo/${id}.webp`) throw Error('Kumo 封面路径不符 ' + src)
  const image = await readFile(resolve(root, src.slice(1)))
  if (image.toString('ascii', 0, 4) !== 'RIFF' || image.toString('ascii', 8, 12) !== 'WEBP' ||
      image.readUInt32LE(4) + 8 !== image.length || !image.equals(await readFile(resolve('public', src.slice(1)))))
    throw Error('专栏封面格式或构建副本不符 ' + src)
  coverBytes += image.length
  paths.set(src, 'Kumo 专栏封面库')
}
console.log(`Kumo 封面 ${columnCovers.length} 张，${coverBytes} B，均与原图一致。`)
for (const [key, url] of Object.entries(footerSheets)) paths.set(url, '页脚画布 · ' + key)
const heroResume = home.match(/<a\b[^>]*\bhero-resume\b[^>]*>[\s\S]*?<\/a>/)?.[0]
if (!heroResume?.includes('href="/resume/"') || !heroResume.includes('在线简历'))
  throw Error('首页 Hero 缺少在线简历按钮')
const cv = await readFile(resolve(root, 'resume/index.html'), 'utf8')
for (const id of personal ? [] : ['education', 'honors', 'skills', 'projects', 'timeline']) {
  if (!cv.includes(`<section id="${id}"`) || !cv.includes(`href="#${id}"`))
    throw Error('简历目录链接或栏目缺失 ' + id)
}
const player = cv.match(/<div\b[^>]*data-music-control[^>]*>/)?.[0] || ''
if (
  !player.includes('data-compact="true"') ||
  !player.includes('data-playing="false"') ||
  cv.includes('点击任意处播放') ||
  (!personal && !cv.includes('data-print-resume'))
)
  throw Error('请检查简历首屏的静默、折叠及打印入口')
const sample = '/files/resume.pdf'
const pdf = resumePdf(resume.pdfUrl) || sample
const download = cv.match(/<a\b[^>]*data-download-resume[^>]*>/)?.[0]
if (personal && (download || !cv.includes('data-content-state="loading"')))
  throw Error('个人站简历应等待在线数据，无默认下载')
if (!personal && (!download?.includes(`href="${pdf}"`) || !download.includes(' download') ||
  !cv.includes('保存 PDF') || !cv.includes('打印简历')))
  throw Error('简历保存或打印入口与配置不一致')
for (const path of personal ? [] : new Set([sample, pdf])) {
  const file = await readFile(resolve(root, '.' + path))
  if (file.toString('ascii', 0, 5) !== '%PDF-' || !file.subarray(-1024).includes('%%EOF'))
    throw Error('简历 PDF 缺失或文件不完整 ' + path)
}

const workView = await readFile(resolve(root, 'works/view/index.html'), 'utf8')
if (!/name="robots" content="noindex,nofollow"/.test(workView) || !workView.includes('OnlineWorkView'))
  throw Error('在线作品入口缺少 noindex 或动态详情组件')
const sitemaps = files.filter((name) => /sitemap.*\.xml$/.test(name))
if (!sitemaps.some((name) => /sitemap-\d+\.xml$/.test(name))) throw Error('缺少站点地图')
for (const file of sitemaps) {
  const xml = await readFile(resolve(root, file), 'utf8')
  const locations = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)]
  if (!locations.length || locations.some(([, href]) => new URL(href).origin !== base.origin))
    throw Error('站点地图来源不一致 ' + file)
  if (personal && /\/(?:works|blog)\/[^<\s]/.test(xml)) throw Error('个人站地图残留详情链接 ' + file)
  if (xml.includes('/works/view/'))
    throw Error('在线作品入口不应进入站点地图')
}
const feed = await readFile(resolve(root, 'rss.xml'), 'utf8')
if (feed.match(/<channel>[\s\S]*?<link>([^<]+)<\/link>/)?.[1] !== base.href)
  throw Error('静态 RSS 频道地址与站点不一致')
if (personal && (!/<channel>[\s\S]*<\/channel>/.test(feed) || /<item\b|\/(?:works|blog)\/[^<\s]/.test(feed)))
  throw Error('个人站静态 RSS 应仅含空频道')
if (
  files.includes('rss.xsl') ||
  /xml-stylesheet|rss\.xsl/i.test(feed) ||
  !/<rss\b[^>]*version="2\.0"/i.test(feed)
)
  throw Error('静态订阅必须是纯 RSS 2.0，不能引用旧的 XSL 样式表')
for (const file of documents) {
  const body = await readFile(resolve(root, file), 'utf8')
  const { references, articles, anchors } = scanDocument(file, body, base)
  if (file.endsWith('.html') && !file.startsWith('demos' + sep)) {
    const href = new URL(file.split(sep).join('/').replace(/index\.html$/, ''), base).href
    if (!body.includes(`<link rel="canonical" href="${href}"`) ||
        !body.includes(`<meta property="og:url" content="${href}"`))
      throw Error(file + ' 的 canonical 或 og:url 与发布地址不一致')
    if (file !== 'index.html' && /<template\b[^>]*id="arrival-template"/.test(body))
      throw Error(file + ' 不应包含首页开场素材')
    const nav = body.match(/<nav\b[^>]*id="main-navigation"[^>]*>([\s\S]*?)<\/nav>/)?.[1] || ''
    if ((nav.match(/href="\/resume\/"/g) || []).length !== 1) throw Error(file + ' 的简历导航不完整')
    if (!/<link\b[^>]*type="application\/rss\+xml"[^>]*href="\/rss.xml"/.test(body))
      throw Error(file + ' 缺少 RSS 自动发现链接')
    if (!anchors.has('/rss/')) throw Error(file + ' 缺少订阅引导入口')
    if (anchors.has('/rss.xml') && file !== 'rss' + sep + 'index.html')
      throw Error(file + ' 的 RSS 入口应先打开订阅引导页')
  }
  if (articles.length) generated.set(file.split(sep).join('/'), articles)
  for (const [path, from] of references) {
    if (!paths.has(path)) paths.set(path, from)
  }
}

// 从最终 HTML 的入口（含 Astro islands、预加载和内联模块）追踪静态及动态依赖。
const graph = JSON.parse(await readFile('.astro/studio-chunks.json', 'utf8'))
const editorFiles = Object.keys(graph).filter((file) => graph[file].editor.length)
const mathFiles = Object.keys(graph).filter((file) => graph[file].math)
if (!mathFiles.length) throw Error('未找到 KaTeX 动态入口')
const mathCSS = []
for (const file of files.filter((name) => name.endsWith('.css'))) {
  if (/\.katex\s*\{/.test(await readFile(resolve(root, file), 'utf8')))
    mathCSS.push(file.split(sep).join('/'))
}
if (!mathCSS.length) throw Error('未找到 KaTeX 样式')
function checkMath(html, label) {
  const initial = linkedChunks(graph, html, false)
  if (
    mathFiles.some((f) => initial.has(f)) ||
    mathCSS.some((f) => html.includes('/' + f)) ||
    /KaTeX_[\w-]+\.\w+\.woff/i.test(html)
  )
    throw Error('入口提前加载 KaTeX ' + label)
}
if (
  !editorFiles.some((file) => graph[file].editor.includes('MarkdownEditor')) ||
  !editorFiles.some((file) => graph[file].editor.includes('@codemirror/view'))
)
  throw Error('构建清单缺少 CodeMirror 编辑器')
function dependencies(html) {
  const linked = linkedChunks(graph, html)
  for (const file of linked) paths.set('/' + file, '可达 JS 分块 · .astro/studio-chunks.json')
  return linked
}
const studioHTML = await readFile(resolve(root, 'studio/index.html'), 'utf8')
const studioFiles = dependencies(studioHTML)
checkMath(studioHTML, 'studio')
for (const file of editorFiles) checkMath('/' + file, file)
let mathRaw = 0,
  mathGzip = 0
for (const file of [...mathFiles, ...mathCSS]) {
  const bytes = await readFile(resolve(root, file))
  const gzip = gzipSync(bytes).length
  console.log('KaTeX ' + file + ' 原始 ' + bytes.length + ' B，gzip ' + gzip + ' B')
  if (mathFiles.includes(file)) {
    if (!studioFiles.has(file)) throw Error('编辑器预览缺少公式模块')
    mathRaw += bytes.length
    mathGzip += gzip
  }
}
const eager = linkedChunks(graph, studioHTML, false)
const managers = Object.keys(graph).filter((file) => graph[file].manager)
if (!managers.length || managers.some((file) => eager.has(file) || !studioFiles.has(file)))
  throw Error('作品、素材、简历、专栏和看板管理组件必须按需加载')
const retryEntries = JSON.parse(await readFile(resolve(root, 'studio/editor-assets.json'), 'utf8'))
for (const name of ['ArticleEditor', 'MarkdownEditor']) {
  const url = retryEntries[name]
  if (
    typeof url !== 'string' ||
    !url.startsWith('/_astro/' + name + '.') ||
    !studioFiles.has(url.slice(1)) ||
    eager.has(url.slice(1))
  )
    throw Error('写作台重试入口必须指向当前构建的懒加载分块 ' + name)
  paths.set(url, '编辑器重试清单')
}
let rawTotal = 0,
  gzipTotal = 0
for (const file of editorFiles) {
  if (!studioFiles.has(file) || eager.has(file)) throw Error('编辑器必须仅在写作台动态加载 ' + file)
  const bytes = await readFile(resolve(root, file))
  const gzip = gzipSync(bytes).length
  rawTotal += bytes.length
  gzipTotal += gzip
  console.log(`${file}  原始 ${bytes.length} B，gzip ${gzip} B`)
}
let publicCount = 0
for (const file of documents.filter(
  (name) => name.endsWith('.html') && name !== 'studio' + sep + 'index.html',
)) {
  const html = await readFile(resolve(root, file), 'utf8')
  const linked = dependencies(html)
  checkMath(html, file)
  if (managers.some((chunk) => linked.has(chunk))) throw Error('公开页引入内容管理面板 ' + file)
  if (file === ['blog', 'read', 'index.html'].join(sep) && !mathFiles.every((f) => linked.has(f)))
    throw Error('在线阅读器缺少公式模块')
  if (editorFiles.some((f) => linked.has(f)) || /@codemirror\/|@lezer\//.test(html))
    throw Error('公开页面引入编辑器 ' + file)
  if (!file.startsWith('demos' + sep) && !linked.size) throw Error('未识别页面入口 ' + file)
  publicCount++
}
console.log(
  `CodeMirror 6 合计原始 ${rawTotal} B，gzip ${gzipTotal} B。${publicCount} 个公开 HTML 入口引入 0 B。`,
)
checkEditorBudget(gzipTotal)
console.log('作品、素材、简历、专栏和看板管理面板在公开页和未登录写作台初始引入 0 B。')
console.log(
  'KaTeX JS 合计原始 ' +
    mathRaw +
    ' B，gzip ' +
    mathGzip +
    ' B。' +
    publicCount +
    ' 个公开 HTML 入口初始引入 0 B。',
)

const search = JSON.parse(await readFile(resolve(root, 'search-index.json'), 'utf8'))
if (!Array.isArray(search)) throw Error('search-index.json 必须是搜索条目数组')
if (personal && JSON.stringify(search) !== JSON.stringify(navigationEntries))
  throw Error('个人站静态搜索只能包含导航')
const indexed = new Set()
for (const [i, item] of search.entries()) {
  const source = `search-index.json[${i}]`
  if (
    !['type', 'title', 'href', 'keywords'].every((key) => typeof item?.[key] === 'string') ||
    !item.href.startsWith('/') ||
    new URL(item.href, base).origin !== base.origin
  )
    throw Error(source + ' 搜索条目无效')
  const path = decodeURIComponent(new URL(item.href, base).pathname)
  indexed.add(path)
  paths.set(path, source)
}
if (
  !search.some(
    (item) =>
      item.href === '/resume/' &&
      item.title === '在线简历' &&
      item.keywords.includes('简历 resume PDF 求职 履历'),
  )
)
  throw Error('search-index.json 缺少在线简历或搜索关键词')

const registry = JSON.parse(await readFile(resolve(root, 'static-posts.json'), 'utf8'))
if (personal && (!Array.isArray(registry) || registry.length !== 0)) throw Error('个人站静态登记必须为空')
for (const slug of checkRegistry(registry, generated)) {
  const path = `/blog/${slug}/`
  if (!indexed.has(path)) throw Error('search-index.json 缺少静态文章 ' + path)
  paths.set(path, '静态文章登记')
}
let missing = 0
for (const [url, from] of paths) {
  if (!(await hasAsset(root, actualNames, url))) {
    console.error(`缺少资源或路径大小写不一致 ${url}，引用位置 ${from}`)
    missing++
  }
}
console.log(`检查了 ${documents.length} 个 HTML/CSS/SVG 文件、${paths.size} 个站内地址，缺失 ${missing} 个。`)
if (missing) process.exitCode = 1
