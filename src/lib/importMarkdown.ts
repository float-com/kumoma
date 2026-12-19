import { Lexer, type Tokens } from 'marked'
import { isMap, parseDocument } from 'yaml'
import type { Article, Preset } from './api'

function scalar(value: unknown) {
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : ''
}

function list(value: unknown) {
  const items = Array.isArray(value) ? value : scalar(value).split(/[、,，\s]+/)
  return [...new Set(items.map(scalar).filter(Boolean))]
}

function safeLink(raw: unknown) {
  const value = scalar(raw)
  if (!value) return null
  if (!/[\x00-\x20\x7f\\]/.test(value)) {
    if (/^\/(?!\/)/.test(value)) return value
    if (/^https?:\/\//i.test(value) && URL.canParse(value)) {
      const url = new URL(value)
      if (!url.username && !url.password) return value
    }
  }
  throw new Error('请将封面或原文链接改为站内路径或 HTTP(S) 地址。')
}

function metadata(text: string): Record<string, unknown> {
  if (text.length > 64000) throw new Error('文件头过长，请精简元数据。')
  const doc = parseDocument(text, { schema: 'core', prettyErrors: false, logLevel: 'silent' })
  if (doc.errors.length || doc.warnings.length || (doc.contents && !isMap(doc.contents)))
    throw new Error('无法解析 YAML 文件头，请检查字段、缩进和引号。')
  try {
    return doc.toJS({ maxAliasCount: 0 }) || {}
  } catch {
    throw new Error('文件头不支持 YAML 别名，请展开后再导入。')
  }
}

export function parseMarkdown(name: string, input: string): Article {
  if (!/\.md$/i.test(name)) throw new Error('请选择一个 .md 文件。')
  const source = input.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  if (!source.trim() || source.includes('\0')) throw new Error('请使用非空的 UTF-8 Markdown 文本。')
  const front = /^---[ \t]*\n([\s\S]*?)^---[ \t]*(?:\n|$)/m.exec(source)
  if (/^---[ \t]*\n/.test(source) && !front) throw new Error('YAML 文件头缺少结束分隔线。')
  const hasFront = front?.index === 0
  const meta = hasFront ? metadata(front[1]) : {}
  let body = hasFront ? source.slice(front[0].length) : source
  if (body.length > 500000) throw new Error('正文超过 50 万字，请拆分后再导入。')
  const blocks = Lexer.lex(body)
  const heading = blocks.find(
    (token): token is Tokens.Heading => token.type === 'heading' && token.depth === 1,
  )
  const paragraph = blocks.find((token): token is Tokens.Paragraph => token.type === 'paragraph')
  const filename = name.replace(/\.md$/i, '')
  const title = scalar(meta.title) || scalar(heading?.text) || filename
  if (heading && heading === blocks[0] && heading.text === title)
    body = body.slice(heading.raw.length).replace(/^\n+/, '')
  const inferred = scalar(paragraph?.text)
    .replace(/!?\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/[*_`]/g, '')
    .replace(/\s+/g, ' ')
    .slice(0, 110)
  const slug = (scalar(meta.slug) || filename)
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^a-z0-9_\p{Script=Han}-]+/gu, '-')
    .replace(/^[-_]+|[-_]+$/g, '')
    .slice(0, 96)
  const preset = scalar(meta.stylePreset ?? meta.style_preset)
  const order = Number(meta.seriesOrder ?? meta.series_order)
  const original = safeLink(meta.originalUrl ?? meta.original_url)
  const tags = list(meta.tags)
  const category =
    scalar(meta.category) || scalar(meta.categories) || list(meta.categories ?? meta.category)[0] || '随笔'
  const summary = scalar(meta.summary) || scalar(meta.description) || inferred
  if (title.length > 150 || category.length > 32 || summary.length > 500)
    throw new Error('标题、分类和摘要最多分别支持 150、32 和 500 个字符。')
  if (tags.length > 18 || tags.some((tag) => tag.length > 32))
    throw new Error('最多使用 18 个标签，每个标签不超过 32 个字符。')
  return {
    title,
    slug,
    category,
    summary,
    tags,
    content_md: body,
    style_preset: ['paper', 'night', 'hud', 'journal'].includes(preset) ? (preset as Preset) : 'paper',
    series: scalar(meta.series) || null,
    series_order: Number.isInteger(order) && order > 0 ? order : null,
    related_projects: list(meta.relatedProjects ?? meta.related_projects),
    cover: safeLink(meta.cover),
    status: 'draft',
    migrated_from:
      scalar(meta.migratedFrom ?? meta.migrated_from) ||
      (/^https?:\/\/(?:[\w-]+\.)*csdn\.net\//i.test(original || '') ? 'CSDN' : null),
    original_url: original,
  }
}

export async function importMarkdown(file: File) {
  if (file.size > 2 * 1024 * 1024) throw new Error('Markdown 文件过大，请拆分后导入。')
  const bytes = await file.arrayBuffer()
  let source: string
  try {
    source = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw new Error('无法读取编码，请将文件另存为 UTF-8。')
  }
  return parseMarkdown(file.name, source)
}
