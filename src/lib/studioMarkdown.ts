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
