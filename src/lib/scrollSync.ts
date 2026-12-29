import { marked, type Token } from 'marked'

export type StudioView = 'split' | 'edit' | 'preview'
export type OutlineItem = { line: number; level: number; title: string }
type Side = 'editor' | 'preview'
export type Anchor = Record<Side, number>

// 大纲和预览都使用 marked 的顶层 token。引用、列表和原始 HTML 内的标题不占用锚点。
export function outlineTokens(source: string, lex = (text: string) => marked.lexer(text, { gfm: true })) {
  const tokens = lex(source.replace(/\r\n?/g, '\n'))
  const positions = new Map<Token, OutlineItem>()
  let line = 1
  for (const token of tokens) {
    if (token.type === 'heading') {
      positions.set(token, {
        line,
        level: token.depth,
        title: token.text.trim().replace(/\s*\n\s*/g, ' ') || '未命名标题',
      })
    }
    line += token.raw.match(/\n/g)?.length ?? 0
  }
  return { tokens, positions }
}

export function markdownHeadings(source: string): OutlineItem[] {
  return [...outlineTokens(source).positions.values()]
}

// 严格递增的坐标才可双向反查。忽略超出可滚动范围的标题，末行统一对齐到底部。
export function scrollAnchors(editor: number[], preview: number[], end: Anchor): Anchor[] {
  const points = [{ editor: 0, preview: 0 }]
  for (let i = 0; i < Math.min(editor.length, preview.length); i++) {
    const last = points[points.length - 1]
    if (
      editor[i] > last.editor &&
      preview[i] > last.preview &&
      editor[i] < end.editor &&
      preview[i] < end.preview
    )
      points.push({ editor: editor[i], preview: preview[i] })
  }
  points.push(end)
  return points
}

export function mappedScroll(points: Anchor[], source: Side, top: number) {
  const target = source === 'editor' ? 'preview' : 'editor'
  if (top <= 0 || !points.length) return 0
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i]
    if (top <= b[source])
      return a[target] + ((top - a[source]) / (b[source] - a[source])) * (b[target] - a[target])
  }
  const end = points[points.length - 1]
  return end[source] > 0 ? end[target] : 0
}

export function syncEnabled(view: StudioView, enabled: boolean) {
  return view === 'split' && enabled
}

export function previewHeadings(preview: HTMLElement) {
  const headings = new Map<number, HTMLElement>()
  for (const node of preview.querySelectorAll<HTMLElement>('.online-markdown [data-source-line]'))
    headings.set(Number(node.dataset.sourceLine), node)
  return headings
}

export function previewOffset(preview: HTMLElement, heading: HTMLElement) {
  return Math.max(
    0,
    heading.getBoundingClientRect().top - preview.getBoundingClientRect().top + preview.scrollTop - 12,
  )
}

// 在滚动帧重新读取锚点，跟上换行、图片、Mermaid 异步撑开的高度。
export function linkScroll(
  editor: HTMLElement,
  preview: HTMLElement,
  editorTops: () => Map<number, number>,
  jumping: () => boolean,
  initial?: Side,
) {
  const controller = new AbortController()
  const options = { passive: true, signal: controller.signal }
  let sourceLock: Side | null = null
  let release = 0
  let frame = 0
  const panes = { editor, preview }
  function follow(side: Side) {
    if (jumping() || (sourceLock && sourceLock !== side)) return
    sourceLock = side
    clearTimeout(release)
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => {
      if (jumping()) {
        sourceLock = null
        return
      }
      const end = {
        editor: editor.scrollHeight - editor.clientHeight,
        preview: preview.scrollHeight - preview.clientHeight,
      }
      if (end.editor <= 0 || end.preview <= 0) {
        sourceLock = null
        return
      }
      // 预览有防抖延迟，仅配对两边都已存在的源行。不可按标题序号配对。
      const rendered = previewHeadings(preview)
      const left: number[] = [],
        right: number[] = []
      for (const [line, top] of editorTops()) {
        const heading = rendered.get(line)
        if (!heading) continue
        left.push(top)
        right.push(previewOffset(preview, heading))
      }
      const points = scrollAnchors(left, right, end)
      const other = side === 'editor' ? preview : editor
      const y = mappedScroll(points, side, panes[side].scrollTop)
      if (Math.abs(y - other.scrollTop) > 0.5) other.scrollTop = y
      // 背景页或繁忙帧可推迟很久，从实际写入时开始拦截回流。
      release = window.setTimeout(() => {
        sourceLock = null
      }, 80)
    })
  }
  if (initial) follow(initial)
  for (const side of ['editor', 'preview'] as const) {
    const element = panes[side]
    element.addEventListener('scroll', () => follow(side), options)
    for (const event of ['pointerdown', 'wheel', 'touchstart']) {
      element.addEventListener(
        event,
        () => {
          if (sourceLock && sourceLock !== side) cancelAnimationFrame(frame)
          sourceLock = null
        },
        options,
      )
    }
  }
  return () => {
    controller.abort()
    clearTimeout(release)
    cancelAnimationFrame(frame)
  }
}
