import { Lexer, type Tokens } from 'marked'
import { isMap, parseDocument } from 'yaml'
import type { Article, Preset } from './api'
import { normalizeArticleUrl, validSlug } from './articles.ts'
import { articleColumns, parseTags } from './studioSnapshots.ts'

type ImportOptions = { plainBody?: boolean }
type Imported = Article & { warnings?: string[] }
export class MarkdownHeaderError extends Error {}

function scalar(value: unknown) {
  if (value instanceof Date && Number.isFinite(value.getTime())) return value.toISOString()
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : ''
}

function list(value: unknown) {
  const items = Array.isArray(value) ? value : scalar(value).split(/[、,，\s]+/)
  return [...new Set(items.map(scalar).filter(Boolean))]
}

function clipped(text: string, limit: number) {
  return Array.from(text)
    .slice(0, limit)
    .join('')
    .replace(/[\uD800-\uDFFF]$/u, '')
}

function metadataReader(warnings: string[]) {
  function text(value: unknown, field: string, limit = 80) {
    if (value == null) return null
    if (typeof value === 'string' && Array.from(value.trim()).length <= limit) return value.trim() || null
    warnings.push('已忽略无效的 ' + field)
    return null
  }
  function link(raw: unknown, field: 'cover' | 'original_url') {
    if (raw == null || (typeof raw === 'string' && !raw.trim())) return null
    const result = typeof raw === 'string' ? normalizeArticleUrl(raw.trim()) : null
    if (!result)
      warnings.push(
        field === 'cover'
          ? '已跳过本地或无效封面（cover），可在发布设置中补传'
          : '已清空无效的原文链接（original_url）',
      )
    return result
  }
  function limit(value: string, field: string, length: number) {
    const result = clipped(value, length)
    if (value !== result) warnings.push(field + '已截取前 ' + length + ' 字')
    return result
  }
  function names(value: unknown, field: string, count: number, fallback?: string) {
    const valid = (item: unknown) => typeof item === 'string' || typeof item === 'number'
    const malformed = value != null && !(Array.isArray(value) ? value.every(valid) : valid(value))
    const items = fallback && typeof value === 'string' ? parseTags(value) : list(value)
    const names = fallback ? articleColumns(items, fallback) : items
    const short = [...new Set(names.map((item) => clipped(item, 32).trim()).filter(Boolean))].slice(0, count)
    if (malformed || names.length !== short.length || names.some((item, i) => short[i] !== item))
      warnings.push(field + '已整理为最多 ' + count + ' 项，每项不超过 32 字')
    return short
  }
  return { text, link, limit, names }
}

function seriesOrder(raw: unknown, warnings: string[]) {
  if (raw == null || (typeof raw === 'string' && !raw.trim())) return null
  const number = typeof raw === 'string' && /^\d+$/.test(raw.trim()) ? Number(raw) : raw
  if (typeof number !== 'number' || !Number.isInteger(number) || number < 1 || number > 100000) {
    warnings.push('已忽略无效的 series_order 篇序')
    return null
  }
  return number
}

function relatedProjects(value: unknown, warnings: string[]): string[] {
  if (value == null || (typeof value === 'string' && !value.trim())) return []
  const items = typeof value === 'string' ? value.split(/[、,，]/) : value
  if (
    !Array.isArray(items) ||
    items.length > 40 ||
    items.some((item) => typeof item !== 'string' || !validSlug(item.trim()))
  ) {
    warnings.push('已忽略无效的 related_projects 关联作品')
    return []
  }
  return [...new Set<string>(items.map((item) => item.trim()))]
}

function metadata(text: string): Record<string, unknown> {
  if (text.length > 64000) throw new MarkdownHeaderError('文件头过长，请精简元数据。')
  const doc = parseDocument(text, { schema: 'core', prettyErrors: false, logLevel: 'silent' })
  if (doc.errors.length || doc.warnings.length || (doc.contents && !isMap(doc.contents)))
    throw new MarkdownHeaderError('无法解析 YAML 文件头，请检查字段、缩进和引号。')
  try {
    return doc.toJS({ maxAliasCount: 0 }) || {}
  } catch {
    throw new MarkdownHeaderError('文件头不支持 YAML 别名，请展开后再导入。')
  }
}

export function parseMarkdown(
  name: string,
  input: string,
  { plainBody = false }: ImportOptions = {},
): Imported {
  if (!/\.md$/i.test(name)) throw new Error('请选择一个 .md 文件。')
  const source = plainBody ? input : input.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  if (!source.trim() || source.includes('\0')) throw new Error('请使用非空的 UTF-8 Markdown 文本。')
  const front = plainBody ? null : /^---[ \t]*\n([\s\S]*?)^---[ \t]*(?:\n|$)/m.exec(source)
  if (!plainBody && /^---[ \t]*\n/.test(source) && !front)
    throw new MarkdownHeaderError('YAML 文件头缺少结束分隔线。')
  const hasFront = front?.index === 0
  const meta = hasFront ? metadata(front[1]) : {}
  const warnings: string[] = []
  const read = metadataReader(warnings)
  let body = hasFront ? source.slice(front[0].length) : source
  if (Array.from(body).length > 500000) throw new Error('正文超过 50 万字，请拆分后再导入。')
  const blocks = Lexer.lex(body)
  const heading = blocks.find(
    (token): token is Tokens.Heading => token.type === 'heading' && token.depth === 1,
  )
  const paragraph = blocks.find((token): token is Tokens.Paragraph => token.type === 'paragraph')
  const filename = name.replace(/\.md$/i, '')
  const title = scalar(meta.title) || scalar(heading?.text) || filename
  const first = blocks.find((token) => token.type !== 'space')
  if (!plainBody && heading && first === heading && heading.text === title) {
    const offset = blocks
      .slice(0, blocks.indexOf(heading))
      .reduce((total, token) => total + token.raw.length, 0)
    body = body.slice(offset + heading.raw.length).replace(/^\n+/, '')
  }
  const inferred = clipped(
    scalar(paragraph?.text)
      .replace(/!?\[([^\]]*)\]\([^)]+\)/g, '$1')
      .replace(/[*_`]/g, '')
      .replace(/\s+/g, ' '),
    110,
  )
  const slug = clipped(
    (scalar(meta.slug) || filename)
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[^a-z0-9_\p{Script=Han}-]+/gu, '-')
      .replace(/^[-_]+|[-_]+$/g, ''),
    96,
  ).replace(/[-_]+$/, '')
  const preset = scalar(meta.stylePreset ?? meta.style_preset)
  const cover = read.link(meta.cover, 'cover')
  const original = read.link(meta.originalUrl ?? meta.original_url, 'original_url')
  const tags = read.names(meta.tags, '标签（tags）', 18)
  const fallback =
    scalar(meta.category) ||
    scalar(meta.categories) ||
    list(meta.categories ?? meta.category)[0] ||
    (meta.columns == null ? '随笔' : '未分类')
  const columns = read.names(
    meta.columns ?? (Array.isArray(meta.categories) ? meta.categories : null),
    '专栏（columns）',
    8,
    fallback,
  )
  const category = columns[0] || '未分类'
  const platform = read.text(meta.sourcePlatform ?? meta.source_platform, 'source_platform 来源平台', 32)
  const identity = meta.sourceId ?? meta.source_id
  let sourceId = read.text(
    typeof identity === 'number' && Number.isSafeInteger(identity) ? String(identity) : identity,
    'source_id 来源标识',
  )
  if (sourceId && !/^[a-zA-Z0-9._-]+$/.test(sourceId)) {
    sourceId = null
    warnings.push('已忽略无效的 source_id 来源标识')
  }
  const summary = scalar(meta.summary) || scalar(meta.description) || inferred
  const draft: Article = {
    title: read.limit(title, '标题（title）', 150),
    slug,
    category,
    columns,
    summary: read.limit(summary, '摘要（summary）', 500),
    tags,
    content_md: body,
    style_preset: ['paper', 'night', 'hud', 'journal'].includes(preset) ? (preset as Preset) : 'paper',
    series: read.text(meta.series, 'series 系列'),
    series_order: seriesOrder(meta.seriesOrder ?? meta.series_order, warnings),
    related_projects: relatedProjects(meta.relatedProjects ?? meta.related_projects, warnings),
    cover,
    status: meta.status === 'private' ? 'private' : 'draft',
    source_platform: platform,
    source_id: sourceId,
    migrated_from:
      read.text(meta.migratedFrom ?? meta.migrated_from, 'migrated_from 迁移来源') ||
      (/^https?:\/\/(?:[\w-]+\.)*csdn\.net\//i.test(original || '') ? 'CSDN' : null),
    original_url: original,
  }
  return warnings.length ? { ...draft, warnings } : draft
}

export async function importMarkdown(file: File, options?: ImportOptions) {
  if (file.size > 2 * 1024 * 1024) throw new Error('Markdown 文件过大，请拆分后导入。')
  const bytes = await file.arrayBuffer()
  let source: string
  try {
    source = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw new Error('无法读取编码，请将文件另存为 UTF-8。')
  }
  return parseMarkdown(file.name, source, options)
}
