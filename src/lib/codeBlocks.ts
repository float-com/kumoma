import { copyText } from './feedback'

const COLLAPSE_LINE_LIMIT = 16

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
    const code = pre.querySelector('code') || pre
    const text = (code.textContent || '').replace(/\n$/, '')
    const lines = text ? text.split('\n').length : 0

    const row = document.createElement('div')
    row.className = 'code-tools'
    const label = document.createElement('span')
    label.textContent = `${pre.dataset.language || 'text'}${lines > 1 ? ` · ${lines} 行` : ''}`
    const actions = document.createElement('div')
    actions.className = 'code-actions'

    let toggleTop: HTMLButtonElement | null = null
    let expandBar: HTMLButtonElement | null = null
    const setCollapsed = (collapsed: boolean) => {
      pre.dataset.collapsed = collapsed ? 'true' : 'false'
      if (toggleTop) toggleTop.textContent = collapsed ? '展开' : '收起'
      if (expandBar) {
        expandBar.textContent = collapsed ? `展开全部 ${lines} 行代码 ↓` : '收起代码块 ↑'
        expandBar.setAttribute('aria-expanded', String(!collapsed))
      }
    }

    if (lines > COLLAPSE_LINE_LIMIT) {
      pre.dataset.collapsible = 'true'
      toggleTop = document.createElement('button')
      toggleTop.type = 'button'
      toggleTop.className = 'code-toggle'
      toggleTop.addEventListener(
        'click',
        () => setCollapsed(pre.dataset.collapsed !== 'true'),
        { signal },
      )
      actions.append(toggleTop)
    }

    const copy = document.createElement('button')
    copy.type = 'button'
    copy.textContent = '复制代码'
    copy.addEventListener(
      'click',
      () => {
        void copyText(code.textContent || '', '代码', code)
      },
      { signal },
    )
    actions.append(copy)
    row.append(label, actions)
    pre.before(row)

    if (lines > COLLAPSE_LINE_LIMIT) {
      expandBar = document.createElement('button')
      expandBar.type = 'button'
      expandBar.className = 'code-expand-bar'
      expandBar.addEventListener(
        'click',
        () => setCollapsed(pre.dataset.collapsed !== 'true'),
        { signal },
      )
      pre.after(expandBar)
      setCollapsed(true)
    }
  }
}
