import { useLayoutEffect, useRef } from 'react'
import { Compartment, EditorState } from '@codemirror/state'
import {
  EditorView,
  keymap,
  lineNumbers,
  placeholder,
  highlightActiveLine,
  highlightActiveLineGutter,
} from '@codemirror/view'
import { history, historyKeymap, indentWithTab, isolateHistory, standardKeymap } from '@codemirror/commands'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { markdownKeymap, markdownLanguage } from '@codemirror/lang-markdown'
import { tags } from '@lezer/highlight'
import { formatChange, type Format } from '../../lib/studioMarkdown'
import { cursorPosition, historyState, runHistory } from '../../lib/studioCommands'
import { trackVisibleCaret } from './visibleCaret'
import { localImages, richPaste } from '../../lib/pasteMarkdown'
import { notify } from '../../lib/feedback'
import { createImageSlots } from './imageSlots'

export type CursorPosition = ReturnType<typeof cursorPosition>
export type HistoryState = ReturnType<typeof historyState>
export interface EditorHandle {
  scroller: HTMLElement
  lineTop(line: number): number
  jump(line: number, behavior: ScrollBehavior): void
  format(action: Format): void
  undo(): void
  redo(): void
  insertSnippet(markdown: string): void
  reserveImages(count: number, point?: { x: number; y: number }): number[]
  imageSlotLost(id: number): boolean
  relocateImages(destination: 'cursor' | 'end'): void
  insertImages(refs: ReadonlyMap<number, string>, retry: boolean): void
  clearImages(): void
}

type Props = {
  initial: string
  onCursor?: (pos: CursorPosition) => void
  onHistory?: (value: HistoryState) => void
  readOnly: boolean
  onChange: (text: string) => void
  onReady: (handle: EditorHandle | null) => void
}

const kumoma = EditorView.theme({
  '&': {
    height: '100%',
    backgroundColor: 'var(--bg-surface)',
    color: 'var(--text-body)',
    fontSize: 'var(--editor-font-size, 14px)',
  },
  '&.cm-focused': { outline: 'none' },
  '.cm-content': { padding: '17px 0 32px', caretColor: 'var(--tea)' },
  '.cm-line': { padding: '0 18px 0 14px' },
  '.cm-scroller': {
    fontFamily: 'var(--mono)',
    lineHeight: '1.9',
    overflow: 'auto',
    overscrollBehavior: 'contain',
  },
  '.cm-gutters': {
    backgroundColor: 'var(--bg-subtle)',
    color: 'var(--step)',
    borderRight: '1px solid var(--border-line)',
  },
  '.cm-lineNumbers .cm-gutterElement': { minWidth: '3em', padding: '0 9px', fontSize: '12px' },
  '.cm-activeLineGutter': { backgroundColor: 'var(--tint)', color: 'var(--tea)', fontWeight: 'bold' },
  '.cm-activeLine': { backgroundColor: 'color-mix(in srgb, var(--accent-gold) 8%, transparent)' },
  '.cm-placeholder': { color: 'var(--step)', fontFamily: 'var(--sans)' },
  '@media (max-width: 640px)': { '.cm-line': { padding: '0 10px' } },
})

const ink = HighlightStyle.define([
  { tag: tags.heading, color: 'var(--tea)', fontWeight: '750' },
  { tag: tags.strong, color: 'var(--text-primary)', fontWeight: '800' },
  { tag: tags.emphasis, fontStyle: 'italic', color: 'var(--tea)' },
  { tag: tags.strikethrough, textDecoration: 'line-through', color: 'var(--step)' },
  { tag: [tags.monospace, tags.literal], color: 'var(--accent-sage)' },
  { tag: [tags.url, tags.link], textDecoration: 'underline', color: 'var(--tea)' },
  { tag: [tags.quote, tags.comment], color: 'var(--step)', fontStyle: 'italic' },
  { tag: [tags.processingInstruction, tags.contentSeparator], color: 'var(--accent-amber)' },
])

function format(view: EditorView, action: Format) {
  if (view.state.readOnly) return false
  view.dispatch({
    ...formatChange(action, view.state.doc.toString(), view.state.selection.main),
    annotations: isolateHistory.of('full'),
    scrollIntoView: true,
    userEvent: 'input.format',
  })
  return true
}

function pair(view: EditorView, text: string) {
  if (view.state.selection.main.empty) return false
  const action = text === '*' ? 'italic' : text === '**' ? 'bold' : text === '`' ? 'inline' : null
  return action ? format(view, action) : false
}

// 每次打开/恢复文章才重建视图。输入、切换布局和保存均沿用同一份撤销历史。
export default function MarkdownEditor({ initial, readOnly, onChange, onReady, onCursor, onHistory }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const active = useRef<{ view: EditorView; lock: Compartment } | null>(null)
  const callbacks = useRef({ onChange, onCursor, onHistory })
  useLayoutEffect(() => {
    callbacks.current = { onChange, onCursor, onHistory }
  }, [onChange, onCursor, onHistory])
  useLayoutEffect(() => {
    const lock = new Compartment()
    const images = createImageSlots()
    let caret: ReturnType<typeof trackVisibleCaret> | undefined
    function report(state: EditorState, historyChanged: boolean) {
      callbacks.current.onCursor?.(cursorPosition(state))
      if (historyChanged) callbacks.current.onHistory?.(historyState(state))
    }
    const view = new EditorView({
      parent: host.current!,
      doc: initial,
      extensions: [
        kumoma,
        EditorView.lineWrapping,
        lineNumbers(),
        highlightActiveLine(),
        highlightActiveLineGutter(),
        EditorState.tabSize.of(2),
        history(),
        lock.of(EditorState.readOnly.of(readOnly)),
        EditorView.contentAttributes.of({
          'aria-label': 'Markdown 正文',
          'aria-multiline': 'true',
          spellcheck: 'false',
        }),
        placeholder('开始写作…  支持粘贴截图和拖入图片或 .md 文件。'),
        // 直接使用 GFM 语法与续行键位，避免捎带嵌入式 HTML / JS 等语言补全包。
        markdownLanguage,
        syntaxHighlighting(ink),
        EditorView.domEventHandlers({
          paste(event, view) {
            const data = event.clipboardData
            if (!data || data.files.length || view.state.readOnly) return false
            const plain = data.getData('text/plain')
            const converted = richPaste(plain, data.getData('text/html'))
            const count = localImages(converted ?? plain)
            if (count)
              notify(
                '检测到 ' + count + ' 处本地路径图片',
                'note',
                '已在预览中保留占位，请拖入或粘贴图片替换。',
              )
            if (!converted) return false
            event.preventDefault()
            view.dispatch({
              ...view.state.replaceSelection(converted),
              annotations: isolateHistory.of('full'),
              scrollIntoView: true,
              userEvent: 'input.paste',
            })
            return true
          },
          keydown(event, view) {
            if (event.isComposing || event.altKey) return false
            if (event.ctrlKey || event.metaKey) {
              if (event.shiftKey) return false
              const k = event.key.toLowerCase()
              const action = k === 'b' ? 'bold' : k === 'i' ? 'italic' : k === 'k' ? 'link' : null
              if (!action) return false
              event.preventDefault()
              event.stopPropagation()
              format(view, action)
              return true
            }
            return pair(view, event.key)
          },
        }),
        EditorView.inputHandler.of((view, _from, _to, text) => pair(view, text)),
        keymap.of([...markdownKeymap, indentWithTab, ...historyKeymap, ...standardKeymap]),
        EditorView.updateListener.of((update) => {
          for (const tr of update.transactions) images.track(tr)
          if (update.docChanged) callbacks.current.onChange(update.state.doc.toString())
          if (update.docChanged || update.selectionSet) report(update.state, update.docChanged)
          if (update.docChanged || update.selectionSet || update.focusChanged) caret?.remember()
        }),
      ],
    })
    active.current = { view, lock }
    caret = trackVisibleCaret(view)
    report(view.state, true)
    function travel(action: 'undo' | 'redo') {
      if (runHistory(view, action)) view.focus()
    }
    function position(line: number) {
      const doc = view.state.doc
      return doc.line(Math.min(doc.lines, Math.max(1, line))).from
    }
    const lineTop = (line: number) => view.lineBlockAt(position(line)).top + view.documentPadding.top
    onReady({
      scroller: view.scrollDOM,
      lineTop,
      jump(line, behavior) {
        view.dispatch({ selection: { anchor: position(line) } })
        view.scrollDOM.scrollTo({ top: Math.max(0, lineTop(line) - 12), behavior })
      },
      format(action) {
        if (format(view, action)) view.focus()
      },
      undo: () => travel('undo'),
      redo: () => travel('redo'),
      insertSnippet(markdown) {
        if (view.state.readOnly) return
        const { head } = view.state.selection.main
        const line = view.state.doc.lineAt(head)
        const insert = (head > line.from ? '\n\n' : '') + markdown + (head < line.to ? '\n\n' : '\n')
        view.dispatch({
          changes: { from: head, insert },
          selection: { anchor: head + insert.length },
          annotations: isolateHistory.of('full'),
          scrollIntoView: true,
          userEvent: 'input.snippet',
        })
        view.focus()
      },
      reserveImages(count, point) {
        const pos = point ? view.posAtCoords(point) : null
        return images.reserve(count, pos ?? view.state.selection.main.to)
      },
      imageSlotLost: images.lost,
      clearImages: images.clear,
      relocateImages(destination) {
        images.relocateLost(view.state, destination)
      },
      insertImages(refs, retry) {
        images.insert(view, refs, retry)
        view.focus()
      },
    })
    return () => {
      images.clear()
      caret?.destroy()
      active.current = null
      onReady(null)
      view.destroy()
    }
  }, [onReady])
  useLayoutEffect(() => {
    const current = active.current
    if (current && current.view.state.readOnly !== readOnly) {
      current.view.dispatch({ effects: current.lock.reconfigure(EditorState.readOnly.of(readOnly)) })
    }
  }, [readOnly])
  return <div className="markdown-editor" ref={host} />
}
