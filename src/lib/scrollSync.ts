export type StudioView = 'split' | 'edit' | 'preview'
export type OutlineItem = { line: number; level: number; title: string }
type Side = 'editor' | 'preview'
export type Anchor = Record<Side, number>

export function markdownHeadings(source: string): OutlineItem[] {
  const headings: OutlineItem[] = []
  let fence = ''
  for (const [index, line] of source.split(/\r?\n/).entries()) {
    const delimiter = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line)
    if (fence) {
      if (delimiter?.[1].startsWith(fence) && !delimiter[2].trim()) fence = ''
      continue
    }
    if (delimiter && !(delimiter[1][0] === '`' && delimiter[2].includes('`'))) {
      fence = delimiter[1]
      continue
    }
    const match = /^ {0,3}(#{1,6})(?:[ \t]+(.*)|$)/.exec(line)
    if (!match) continue
    const title = (match[2] || '').replace(/(?:^|\s)#+\s*$/, '').trim()
    headings.push({ line: index + 1, level: match[1].length, title: title || '未命名标题' })
  }
  return headings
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
  return Array.from(preview.querySelectorAll<HTMLElement>('.online-markdown :is(h1,h2,h3,h4,h5,h6)'))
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
  editorTops: () => number[],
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
    release = window.setTimeout(() => {
      sourceLock = null
    }, 80)
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => {
      if (jumping()) return
      const end = {
        editor: editor.scrollHeight - editor.clientHeight,
        preview: preview.scrollHeight - preview.clientHeight,
      }
      if (end.editor <= 0 || end.preview <= 0) return
      const points = scrollAnchors(
        editorTops(),
        previewHeadings(preview).map((h) => previewOffset(preview, h)),
        end,
      )
      const other = side === 'editor' ? preview : editor
      const y = mappedScroll(points, side, panes[side].scrollTop)
      if (Math.abs(y - other.scrollTop) > 0.5) other.scrollTop = y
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
