import { render, type InitializeConfig } from 'mermaid'
import { copyText } from './feedback'

let diagramId = 0

function diagramTheme(root: HTMLElement): InitializeConfig {
  const css = getComputedStyle(root)
  const color = (key: string) => css.getPropertyValue('--' + key).trim()
  const surface = color('bg-surface')
  const paper = color('bg-canvas')
  const subtle = color('bg-subtle')
  const ink = color('text-primary')
  const tea = color('tea')
  const sage = color('accent-sage')
  const gold = color('accent-gold')
  return {
    startOnLoad: false,
    securityLevel: 'strict',
    theme: 'base',
    fontFamily: color('sans'),
    themeVariables: {
      darkMode:
        !!root.closest('[data-preset="night"]') || document.documentElement.dataset.theme === 'dark',
      background: surface,
      primaryColor: subtle,
      primaryTextColor: ink,
      primaryBorderColor: tea,
      secondaryColor: paper,
      secondaryTextColor: ink,
      secondaryBorderColor: sage,
      tertiaryColor: surface,
      tertiaryTextColor: ink,
      tertiaryBorderColor: gold,
      lineColor: tea,
      textColor: ink,
      mainBkg: subtle,
      nodeBorder: tea,
      clusterBkg: paper,
      clusterBorder: gold,
      edgeLabelBackground: paper,
      nodeTextColor: ink,
      titleColor: ink,
      actorBkg: subtle,
      actorTextColor: ink,
      actorBorder: sage,
      actorLineColor: tea,
      signalColor: tea,
      signalTextColor: ink,
      noteBkgColor: paper,
      noteBorderColor: gold,
      noteTextColor: ink,
      labelBoxBkgColor: subtle,
      labelBoxBorderColor: sage,
      labelTextColor: ink,
      sequenceNumberColor: ink,
      activationBorderColor: tea,
      activationBkgColor: subtle,
    },
  }
}

export function mountDiagrams(blocks: HTMLPreElement[], signal: AbortSignal) {
  if (signal.aborted) return
  const entries = blocks.map((pre, i) => {
    const source = pre.querySelector('code') || pre
    const text = source.textContent || ''
    const figure = document.createElement('figure')
    figure.className = 'diagram'
    const tools = document.createElement('figcaption')
    tools.className = 'code-tools'
    const label = document.createElement('span')
    label.textContent = 'MERMAID'
    const view = document.createElement('div')
    view.className = 'mermaid'
    const size = document.createElement('button')
    size.type = 'button'
    size.hidden = true
    let originalWidth = 0
    let natural = false
    const resizeDiagram = () => {
      size.hidden = view.hidden || originalWidth <= width
      view.querySelector('svg')?.setAttribute('width', natural && !size.hidden ? String(originalWidth) : '100%')
      size.textContent = natural ? '适应宽度' : '原尺寸'
      size.setAttribute('aria-pressed', String(natural))
    }
    size.addEventListener('click', () => {
      natural = !natural
      resizeDiagram()
    })
    const toggle = document.createElement('button')
    toggle.type = 'button'
    toggle.hidden = true
    toggle.addEventListener('click', () => {
      view.hidden = !view.hidden
      pre.hidden = !view.hidden
      resizeDiagram()
      toggle.textContent = view.hidden ? '显示图表' : '查看源码'
    })
    const copy = document.createElement('button')
    copy.type = 'button'
    copy.textContent = '复制代码'
    copy.addEventListener('click', () => {
      void copyText(text, '代码', source)
    })
    tools.append(label, toggle, size, copy)
    pre.before(figure)
    figure.append(tools, view, pre)
    let revision = 0
    let width = 0
    async function draw(force = false) {
      if (signal.aborted) return
      const available = Math.floor(figure.clientWidth - 24)
      if (available <= 0) {
        // 让未完成的旧绘制失效。ResizeObserver 会在重新可见时以实际宽度绘制。
        width = 0
        revision++
        return
      }
      if (!force && available === width) return
      width = available
      const version = ++revision
      try {
        const { svg } = await render(`kumoma-diagram-${++diagramId}`, text, {
          config: diagramTheme(figure),
          availableWidth: available,
        })
        if (signal.aborted || revision !== version) return
        const drawing = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement
        if (drawing.localName !== 'svg') throw Error('Invalid diagram')
        drawing.setAttribute(
          'aria-label',
          drawing.querySelector('title')?.textContent || `文章图表 ${i + 1}`,
        )
        drawing.setAttribute('role', 'img')
        originalWidth = Number(drawing.getAttribute('viewBox')?.split(/[ ,]+/)[2]) || 0
        view.replaceChildren(drawing)
        if (toggle.hidden) {
          toggle.hidden = false
          toggle.textContent = '查看源码'
          pre.hidden = true
          view.hidden = false
        }
        label.textContent = 'MERMAID'
        resizeDiagram()
      } catch {
        if (signal.aborted || revision !== version) return
        label.textContent = '图表未能渲染，显示源码'
        pre.hidden = false
        view.hidden = true
        toggle.hidden = true
        size.hidden = true
      }
    }
    const resize = new ResizeObserver(() => void draw())
    resize.observe(figure)
    void draw()
    return { draw, resize }
  })
  const observer = new MutationObserver(() => entries.forEach((entry) => void entry.draw(true)))
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
  signal.addEventListener('abort', () => {
    observer.disconnect()
    entries.forEach((entry) => entry.resize.disconnect())
  })
}
