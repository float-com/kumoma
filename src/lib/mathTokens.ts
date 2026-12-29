import { Marked } from 'marked'

export type Formula = { raw: string; tex: string; display: boolean }

// 交给 marked 处理围栏、缩进代码、反引号与反斜线转义。扩展仅在可解析行内文本处运行。
function formulaAt(source: string): Formula | undefined {
  if (source[0] !== '$') return
  const display = source[1] === '$'
  const n = display ? 2 : 1
  if (!display && /^\$\s/.test(source)) return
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
    if (!display && (/\s$/.test(tex) || price || /[\d$]/.test(source[i + 1] || ''))) return
    return { tex, display, raw: source.slice(0, i + n) }
  }
}

export function mathLexer(marker: string) {
  const formulas: Formula[] = []
  const parser = new Marked({
    extensions: [
      {
        name: 'formula',
        level: 'inline',
        start: (src) => src.indexOf('$'),
        tokenizer(src) {
          if (this.lexer.state.inRawBlock) return
          const formula = formulaAt(src)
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
