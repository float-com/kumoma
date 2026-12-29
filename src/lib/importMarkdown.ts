import { Lexer, type Tokens } from 'marked'
import { isMap, parseDocument } from 'yaml'
import type { Article, Preset } from './api'
import { validArticleUrl, validSlug } from './articles.ts'
import { articleColumns, columnsError, parseTags } from './studioSnapshots.ts'

type ImportOptions = { plainBody?: boolean }
export class MarkdownHeaderError extends Error {}

function scalar(value: unknown) {
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : ''
}

function list(value: unknown) {
  const items = Array.isArray(value) ? value : scalar(value).split(/[、,，\s]+/)
  return [...new Set(items.map(scalar).filter(Boolean))]
}

function importColumns(value: unknown, category: string) {
  if (value != null && typeof value !== 'string' &&
      (!Array.isArray(value) || !value.every((item) => typeof item === 'string' || typeof item === 'number')))
    throw new Error('columns 专栏请用逗号、顿号分隔或填写数组。')
  const columns = articleColumns(typeof value === 'string' ? parseTags(value) : list(value), category)
  const issue = columnsError(columns)
  if (issue) throw new Error(issue)
  return columns
}

function clipped(text: string, limit: number) {
  return Array.from(text)
    .slice(0, limit)
    .join('')
    .replace(/[\uD800-\uDFFF]$/u, '')
}

function optionalText(value: unknown, field: string, limit = 80) {
  if (value == null) return null
  if (typeof value !== 'string' || Array.from(value.trim()).length > limit)
    throw new Error(field + ' 必须为不超过 ' + limit + ' 个字符的文本。')
  return value.trim() || null
}

function safeLink(raw: unknown, field: string) {
  const url = optionalText(raw, field, 2048)
  if (url && !validArticleUrl(url)) throw new Error(field + ' 请使用站内绝对路径或有效的 HTTP(S) 地址。')
  return url
}

function seriesOrder(raw: unknown) {
  if (raw == null || (typeof raw === 'string' && !raw.trim())) return null
  const number = typeof raw === 'string' && /^\d+$/.test(raw.trim()) ? Number(raw) : raw
  if (typeof number !== 'number' || !Number.isInteger(number) || number < 1 || number > 100000)
    throw new Error('series_order 篇序必须是 1 到 100000 之间的整数。')
  return number
}

function relatedProjects(value: unknown): string[] {
  if (value == null || (typeof value === 'string' && !value.trim())) return []
  const items = typeof value === 'string' ? value.split(/[、,，]/) : value
  if (
    !Array.isArray(items) ||
    items.length > 40 ||
    items.some((item) => typeof item !== 'string' || !validSlug(item.trim()))
  )
    throw new Error('related_projects 最多 40 项，每个关联作品都要填写合法 Slug。')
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

export function parseMarkdown(name: string, input: string, { plainBody = false }: ImportOptions = {}): Article {
  if (!/\.md$/i.test(name)) throw new Error('请选择一个 .md 文件。')
  const source = plainBody ? input : input.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  if (!source.trim() || source.includes('\0')) throw new Error('请使用非空的 UTF-8 Markdown 文本。')
  const front = plainBody ? null : /^---[ \t]*\n([\s\S]*?)^---[ \t]*(?:\n|$)/m.exec(source)
  if (!plainBody && /^---[ \t]*\n/.test(source) && !front)
    throw new MarkdownHeaderError('YAML 文件头缺少结束分隔线。')
  const hasFront = front?.index === 0
  const meta = hasFront ? metadata(front[1]) : {}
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
  const order = seriesOrder(meta.seriesOrder ?? meta.series_order)
  const original = safeLink(meta.originalUrl ?? meta.original_url, 'original_url 原文链接')
  const tags = list(meta.tags)
  const fallback =
    scalar(meta.category) || scalar(meta.categories) || list(meta.categories ?? meta.category)[0] ||
    (meta.columns == null ? '随笔' : '未分类')
  const columns = importColumns(meta.columns ?? (Array.isArray(meta.categories) ? meta.categories : null), fallback)
  const category = columns[0] || '未分类'
  const platform = optionalText(meta.sourcePlatform ?? meta.source_platform, 'source_platform 来源平台', 32)
  const identity = meta.sourceId ?? meta.source_id
  const sourceId = optionalText(
    typeof identity === 'number' && Number.isSafeInteger(identity) ? String(identity) : identity,
    'source_id 来源标识',
  )
  if (sourceId && !/^[a-zA-Z0-9._-]+$/.test(sourceId))
    throw new Error('source_id 来源标识仅支持英文字母、数字、点、下划线和短横线。')
  const summary = scalar(meta.summary) || scalar(meta.description) || inferred
  if (Array.from(title).length > 150 || Array.from(category).length > 32 || Array.from(summary).length > 500)
    throw new Error('标题、分类和摘要最多分别支持 150、32 和 500 个字符。')
  if (tags.length > 18 || tags.some((tag) => Array.from(tag).length > 32))
    throw new Error('最多使用 18 个标签，每个标签不超过 32 个字符。')
  return {
    title,
    slug,
    category,
    columns,
    summary,
    tags,
    content_md: body,
    style_preset: ['paper', 'night', 'hud', 'journal'].includes(preset) ? (preset as Preset) : 'paper',
    series: optionalText(meta.series, 'series 系列'),
    series_order: order,
    related_projects: relatedProjects(meta.relatedProjects ?? meta.related_projects),
    cover: safeLink(meta.cover, 'cover 封面'),
    status: meta.status === 'private' ? 'private' : 'draft',
    source_platform: platform,
    source_id: sourceId,
    migrated_from:
      optionalText(meta.migratedFrom ?? meta.migrated_from, 'migrated_from 迁移来源') ||
      (/^https?:\/\/(?:[\w-]+\.)*csdn\.net\//i.test(original || '') ? 'CSDN' : null),
    original_url: original,
  }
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
