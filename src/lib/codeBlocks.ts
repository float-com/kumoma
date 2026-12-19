import { copyText } from './feedback'

export function enhanceCode(root: ParentNode, signal: AbortSignal) {
  const diagrams = [...root.querySelectorAll<HTMLPreElement>('pre[data-language="mermaid"]')]
  if (diagrams.length) {
    void import('./mermaid')
      .then(({ mountDiagrams }) => mountDiagrams(diagrams, signal))
      .catch(() => {
        if (!signal.aborted)
          diagrams.forEach((pre) => pre.setAttribute('aria-label', '图表未加载，显示 Mermaid 源码'))
      })
  }
  for (const pre of root.querySelectorAll<HTMLPreElement>('pre:not([data-language="mermaid"])')) {
    if (pre.previousElementSibling?.classList.contains('code-tools')) continue
    const row = document.createElement('div')
    row.className = 'code-tools'
    const label = document.createElement('span')
    label.textContent = pre.dataset.language || 'text'
    const copy = document.createElement('button')
    copy.type = 'button'
    copy.textContent = '复制代码'
    copy.addEventListener(
      'click',
      () => {
        const code = pre.querySelector('code') || pre
        void copyText(code.textContent || '', '代码', code)
      },
      { signal },
    )
    row.append(label, copy)
    pre.before(row)
  }
}
