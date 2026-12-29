import katex from 'katex'
import mathCSS from 'katex/dist/katex.min.css?url'
import type { Formula } from './mathTokens'

export function typeset(nodes: Map<HTMLElement, Formula>, signal: AbortSignal) {
  if (signal.aborted) return
  // Astro 会把普通 CSS import 提前合入阅读器入口。按 URL 引入，只在真有公式时加载。
  if (!document.querySelector('link[data-kumoma-math]')) {
    const link = document.createElement('link')
    link.rel = 'stylesheet'
    link.href = mathCSS
    link.dataset.kumomaMath = ''
    link.onerror = () => link.remove()
    document.head.append(link)
  }
  for (const [node, formula] of nodes) {
    if (signal.aborted) return
    try {
      katex.render(formula.tex, node, {
        displayMode: formula.display,
        throwOnError: false,
        strict: 'ignore',
        trust: false,
        maxSize: 20,
        maxExpand: 1000,
      })
      if (node.querySelector('.katex-error')) node.textContent = formula.raw
    } catch {
      node.textContent = formula.raw
    }
  }
}
