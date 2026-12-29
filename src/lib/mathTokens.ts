import { Marked } from 'marked'
import { spacedImage } from './imageReferences.ts'

export type Formula = { raw: string; tex: string; display: boolean }

// 交给 marked 处理围栏、缩进代码、反引号与反斜线转义。扩展仅在可解析行内文本处运行。
function formulaAt(source: string, previous = ''): Formula | undefined {
  if (source[0] !== '$') return
  const display = source[1] === '$'
  const n = display ? 2 : 1
  if (!display && (/^\$\s/.test(source) || /[A-Za-z0-9_]$/.test(previous))) return
  for (let i = n; i < Math.min(source.length, 16384); i++) {
    if (source[i] === '\\' && source[i + 1] !== '\n') {
      i++
      continue
    }
    if (source[i] === '\n' && (!display || /^\n[ \t]*\n/.test(source.slice(i)))) return
    if (source[i] !== '$') continue
    if (display && source[i + 1] !== '$') continue
    const tex = source.slice(n, i)
    if (!tex.trim() || tex.includes('`')) return
    const price = /^[\d,.]+(?:\s|$)/.test(tex) && !/[=+*/^_\\-]/.test(tex)
    if (!display && (/\s$/.test(tex) || price || /[A-Za-z0-9_${]/.test(source[i + 1] || ''))) return
    return { tex, display, raw: source.slice(0, i + n) }
  }
}

export function mathLexer(marker: string) {
  const formulas: Formula[] = []
  const parser = new Marked({
    extensions: [
      {
        name: 'spacedImage',
        level: 'inline',
        tokenizer(src) {
          if (!this.lexer.state.inRawBlock) return spacedImage(src)
        },
      },
      {
        name: 'displayFormula',
        level: 'block',
        start(src) {
          const line = src.search(/\n {0,3}\$\$/)
          if (line >= 0) return line + 1
        },
        tokenizer(src) {
          if (!/^ {0,3}\$\$/.test(src)) return
          const indent = src.indexOf('$')
          const formula = formulaAt(src.slice(indent))
          if (!formula) return
          const end = indent + formula.raw.length
          const tail = /^[ \t]*(?:\n|$)/.exec(src.slice(end))
          if (!tail) return
          // 先保护完整块，避免 +、> 等被拆成列表或引用，再按文档顺序生成占位符。
          const raw = src.slice(0, end + tail[0].length)
          return { type: 'paragraph', raw, text: formula.raw, tokens: this.lexer.inline(formula.raw) }
        },
      },
      {
        name: 'formula',
        level: 'inline',
        start: (src) => src.indexOf('$'),
        tokenizer(src, tokens) {
          if (this.lexer.state.inRawBlock) return
          const formula = formulaAt(src, tokens.at(-1)?.raw)
          if (!formula) return
          const index = formulas.push(formula) - 1
          // 原文不拼进 HTML。清洗后仅识别本次渲染生成的标记。
          return { type: 'html', raw: formula.raw, text: '<kbd class="' + marker + index + '"></kbd>' }
        },
      },
    ],
  })
  return { formulas, lex: (src: string) => parser.lexer(src) }
}
