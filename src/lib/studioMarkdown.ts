import { Lexer, type Token, type Tokens } from 'marked'

export function slugifyTitle(title: string, now = new Date()): string {
  // 与 validSlug 的字符集对齐，截断时不要留下不完整的增补区汉字。
  const slug = title
    // 先分隔符号，避免 NFKC 把纯符号标题（如 ™）变成文字。
    .replace(/\p{S}+/gu, '-')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^a-z0-9\p{Script=Han}]+/gu, '-')
    .replace(/^-/, '')
    .slice(0, 64)
    .replace(/[\uD800-\uDBFF]$/, '')
    .replace(/-+$/, '')
  if (slug) return slug
  const part = (n: number) => String(n).padStart(2, '0')
  const date = Number.isFinite(now.getTime()) ? now : new Date(0)
  const year = String(date.getFullYear()).padStart(4, '0').slice(-4)
  return (
    'draft-' +
    year +
    part(date.getMonth() + 1) +
    part(date.getDate()) +
    '-' +
    part(date.getHours()) +
    part(date.getMinutes()) +
    part(date.getSeconds())
  )
}

function inlineText(tokens: Token[]): string {
  return tokens
    .map((token): string => {
      if (token.type === 'image' || token.type === 'html' || token.type === 'checkbox') return ''
      if (token.type === 'br') return ' '
      if ('tokens' in token && token.tokens) return inlineText(token.tokens)
      return 'text' in token ? token.text : ''
    })
    .join('')
}

function firstParagraph(blocks: Token[]): string {
  for (const block of blocks) {
    if (block.type === 'blockquote' || block.type === 'list') {
      const children =
        block.type === 'list'
          ? block.items.flatMap((item: Tokens.ListItem) => item.tokens)
          : 'tokens' in block
            ? block.tokens
            : []
      const nested = firstParagraph(children)
      if (nested) return nested
    }
    if (block.type !== 'paragraph' && block.type !== 'text') continue
    const text = (block.tokens ? inlineText(block.tokens) : block.text).replace(/\s+/g, ' ').trim()
    if (text) return text
  }
  return ''
}

// 只提取文本，不渲染 HTML，不改写粘贴到编辑器中的 Markdown。
export function extractSummary(markdown: string, maxLen = 120): string {
  if (maxLen <= 0) return ''
  const text = firstParagraph(Lexer.lex(markdown, { gfm: true }))
  return Array.from(text).slice(0, maxLen).join('')
}

const surrounds = {
  bold: ['**', '重点', '**'],
  italic: ['*', '斜体', '*'],
  strike: ['~~', '删除线', '~~'],
  inline: ['`', '代码', '`'],
  link: ['[', '链接文字', '](https://)'],
  code: ['```python\n', 'print("Kumoma")', '\n```'],
  mermaid: ['```mermaid\n', 'flowchart LR\n  A[Astro] --> B[FastAPI]\n  B --> C[(SQLite)]', '\n```'],
  table: ['| ', '字段', ' | 说明 |\n| --- | --- |\n| name | 云隙 |'],
  divider: ['', '---', ''],
}
const prefixes = {
  h1: '# ',
  h2: '## ',
  h3: '### ',
  h4: '#### ',
  quote: '> ',
  unordered: '- ',
  ordered: '1. ',
  task: '- [ ] ',
}
export type Format = keyof typeof surrounds | keyof typeof prefixes
export type EditRange = { from: number; to: number }

// 给 CM 一次完整的替换与选区，任何按钮都只占一步撤销。
export function formatChange(action: Format, text: string, range: EditRange) {
  let { from, to } = range
  let selected = text.slice(from, to)
  let before = '',
    after = ''
  if (action in prefixes) {
    if (from > 0) from = text.lastIndexOf('\n', from - 1) + 1
    const end = text.indexOf('\n', to)
    to = to > from && text[to - 1] === '\n' ? to - 1 : end === -1 ? text.length : end
    const heading = action.startsWith('h')
    const prefix = prefixes[action as keyof typeof prefixes]
    const lines = text.slice(from, to).split('\n')
    const result = lines
      .map((value, index) => {
        const line = heading ? value.replace(/^ {0,3}#{1,6}(?:[ \t]+|$)/, '') : value
        const marker = action === 'ordered' ? String(index + 1) + '. ' : prefix
        return marker + (line || (heading ? '标题' : action === 'quote' ? '一句话' : '列表项'))
      })
      .join('\n')
    before = prefix
    selected = result.slice(prefix.length)
  } else {
    const [prefix, example, suffix] = surrounds[action as keyof typeof surrounds]
    before = prefix
    after = suffix
    if (action === 'divider') {
      from = to
      selected = example
      // 紧贴段落的 --- 是 Setext 二级标题，分割线必须另起一段。
      if (from > 1 && text[from - 1] === '\n' && text[from - 2] !== '\n') before = '\n'
    }
    if (!selected) selected = example
    if (['code', 'mermaid', 'table', 'divider'].includes(action)) {
      if (from && text[from - 1] !== '\n') before = '\n\n' + before
      if (text[to] !== '\n') after += '\n'
    }
  }
  const anchor = from + before.length
  return {
    changes: { from, to, insert: before + selected + after },
    selection: { anchor, head: anchor + selected.length },
  }
}
