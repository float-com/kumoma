import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Bold,
  ChevronDown,
  Code2,
  Columns2,
  Copy,
  Download,
  Ellipsis,
  Eye,
  FilePlus2,
  FileUp,
  GitFork,
  Heading,
  Heading1,
  Heading2,
  Heading3,
  Heading4,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListChecks,
  ListOrdered,
  Minus,
  Palette,
  Quote,
  Redo2,
  SquareCode,
  Strikethrough,
  Table2,
  TextQuote,
  Undo2,
} from 'lucide-react'
import { presets, type Article } from '../../lib/api'
import { copyText, notify } from '../../lib/feedback'
import { slugifyTitle, type Format } from '../../lib/studioMarkdown'
import type { StudioView } from '../../lib/scrollSync'
import type { HistoryState } from './MarkdownEditor'

const views = [
  ['edit', 'Markdown', Code2],
  ['split', '比对', Columns2],
  ['preview', '预览', Eye],
] as const
type Tool = [Format, string, typeof Bold]
const headings: Tool[] = [
  ['h1', '一级标题', Heading1],
  ['h2', '二级标题', Heading2],
  ['h3', '三级标题', Heading3],
  ['h4', '四级标题', Heading4],
]
const lists: Tool[] = [
  ['unordered', '无序列表', List],
  ['ordered', '有序列表', ListOrdered],
  ['task', '任务列表', ListChecks],
]
const code: Tool[] = [
  ['inline', '行内代码', Code2],
  ['code', '代码块', SquareCode],
  ['mermaid', 'Mermaid 图表', GitFork],
]
const more: Tool[] = [
  ['quote', '引用', Quote],
  ['divider', '分割线', Minus],
  ['table', '表格模板', Table2],
]

function Menu({
  title,
  icon: Icon,
  short,
  disabled,
  children,
}: {
  title: string
  icon: typeof Bold
  short?: boolean
  disabled?: boolean
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  function focusItem(index: number) {
    const items = menu.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')
    if (items?.length) items[(index + items.length) % items.length].focus()
  }
  function toggle(keyboard: boolean, last = false) {
    setOpen(keyboard || !open)
    if (keyboard) requestAnimationFrame(() => focusItem(last ? -1 : 0))
  }
  useEffect(() => {
    if (!open) return
    const outside = (e: Event) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      setOpen(false)
      trigger.current?.focus()
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside, true)
    document.addEventListener('keydown', escape, true)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside, true)
      document.removeEventListener('keydown', escape, true)
    }
  }, [open])
  return (
    <div className="tool-menu" ref={root}>
      <button
        type="button"
        ref={trigger}
        aria-label={title}
        title={title}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        onClick={(e) => toggle(e.detail === 0)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            toggle(true, e.key === 'ArrowUp')
          }
        }}
      >
        <Icon size={17} />
        {!short && <span>{title}</span>}
        <ChevronDown className="menu-caret" size={12} />
      </button>
      {open && (
        <div
          className="tool-options"
          role="menu"
          aria-label={title}
          ref={menu}
          onClick={(e) => {
            if ((e.target as Element).closest('button')) setOpen(false)
          }}
          onKeyDown={(e) => {
            if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return
            e.preventDefault()
            const items = Array.from(e.currentTarget.querySelectorAll('button:not(:disabled)'))
            const i = items.findIndex((b) => b === document.activeElement)
            focusItem(e.key === 'Home' ? 0 : e.key === 'End' ? -1 : i + (e.key === 'ArrowDown' ? 1 : -1))
          }}
        >
          {children}
        </div>
      )}
    </div>
  )
}

type Props = {
  draft: Article
  view: StudioView
  narrow: boolean
  history: HistoryState
  locked: boolean
  busy: boolean
  styleOpen: boolean
  setLayout: (view: StudioView) => void
  format: (key: Format) => void
  travel: (direction: 'undo' | 'redo') => void
  style: () => void
  chooseImage: () => void
  importFile: () => void
  create: () => void
}
export function downloadMarkdown(draft: Article) {
  const link = document.createElement('a')
  const url = URL.createObjectURL(new Blob([draft.content_md], { type: 'text/markdown;charset=utf-8' }))
  link.href = url
  link.download = (draft.slug || slugifyTitle(draft.title)) + '.md'
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 30000)
  notify('已导出 Markdown', 'note', link.download)
}

export default function EditorToolbar({
  draft,
  view,
  narrow,
  history,
  locked,
  busy,
  styleOpen,
  setLayout,
  format,
  travel,
  style,
  chooseImage,
  importFile,
  create,
}: Props) {
  const fallback = useRef<HTMLSpanElement>(null)
  const choices = (tools: Tool[]) =>
    tools.map(([key, label, Icon]) => (
      <button type="button" role="menuitem" key={key} onClick={() => format(key)}>
        <Icon size={17} />
        {label}
      </button>
    ))
  const direct = (key: Format, label: string, Icon: typeof Bold, shortcut?: string, show = false) => (
    <button
      type="button"
      title={shortcut ? label + ' (Ctrl / ⌘ + ' + shortcut + ')' : label}
      aria-label={label}
      disabled={locked}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => format(key)}
    >
      <Icon size={17} />
      {show && <span>{label}</span>}
    </button>
  )
  async function copy() {
    const node = fallback.current!
    node.textContent = draft.content_md
    if (await copyText(draft.content_md, 'Markdown', node)) node.textContent = ''
  }
  return (
    <div className="writing-tools">
      <div className="work-controls">
        <div className="view-picker" role="group" aria-label="编辑器布局">
          {views.map(([id, label, Icon]) =>
            id === 'split' && narrow ? null : (
              <button type="button" key={id} aria-pressed={view === id} onClick={() => setLayout(id)}>
                <Icon size={15} />
                {label}
              </button>
            ),
          )}
        </div>
        <div className="view-actions">
          <button
            type="button"
            title="撤销 (Ctrl / ⌘ + Z)"
            aria-label="撤销"
            disabled={locked || !history.canUndo}
            onClick={() => travel('undo')}
          >
            <Undo2 size={17} />
          </button>
          <button
            type="button"
            title="重做 (Ctrl + Y)"
            aria-label="重做"
            disabled={locked || !history.canRedo}
            onClick={() => travel('redo')}
          >
            <Redo2 size={17} />
          </button>
          <button
            type="button"
            className="preset-shortcut"
            onClick={style}
            aria-expanded={styleOpen}
            title="更换文章背景风格"
          >
            <Palette size={15} />
            {presets[draft.style_preset]}
            <ChevronDown size={12} />
          </button>
        </div>
      </div>
      <div className="format-tools" role="toolbar" aria-label="排版工具">
        {direct('bold', '粗体', Bold, 'B')}
        {direct('italic', '斜体', Italic, 'I')}
        <Menu short title="标题" icon={Heading} disabled={locked}>
          {choices(headings)}
        </Menu>
        {direct('strike', '删除线', Strikethrough)}
        <i />
        <Menu title="列表" icon={List} disabled={locked}>
          {choices(lists)}
        </Menu>
        <Menu title="代码块" icon={Code2} disabled={locked}>
          {choices(code)}
        </Menu>
        <Menu title="更多格式" icon={TextQuote} disabled={locked}>
          {choices(more)}
        </Menu>
        <i />
        <button
          type="button"
          title="选择图片或 Ctrl + V 粘贴"
          aria-label="图片"
          disabled={busy || locked}
          onClick={chooseImage}
        >
          <ImagePlus size={17} />
          <span>图片</span>
        </button>
        {direct('link', '链接', Link2, 'K', true)}
        <button type="button" title="导入 .md" aria-label="导入 .md" disabled={busy} onClick={importFile}>
          <FileUp size={17} />
          <span>导入 .md</span>
        </button>
        <Menu title="更多操作" icon={Ellipsis}>
          <button type="button" role="menuitem" disabled={busy} onClick={create}>
            <FilePlus2 size={16} />
            新建空白文章
          </button>
          <button type="button" role="menuitem" onClick={() => downloadMarkdown(draft)}>
            <Download size={16} />
            导出本地 .md
          </button>
          <button type="button" role="menuitem" onClick={copy}>
            <Copy size={16} />
            复制全文 Markdown
          </button>
        </Menu>
      </div>
      <span ref={fallback} className="sr-only" style={{ whiteSpace: 'pre-wrap' }} />
    </div>
  )
}
