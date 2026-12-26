import { lazy, Suspense, useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import {
  Bold,
  Code2,
  Columns2,
  Eye,
  GitFork,
  Heading1,
  Heading2,
  Heading3,
  ImagePlus,
  Italic,
  Link2,
  Link2Off,
  List,
  ListChecks,
  ListOrdered,
  ListTree,
  Maximize2,
  Minimize2,
  Minus,
  PenLine,
  Quote,
  SquareCode,
  Strikethrough,
  Table2,
  X,
} from 'lucide-react'
import { errorText, upload, uploadSummary, type UploadResult } from '../../lib/api'
import { words } from '../../lib/articles'
import { notify } from '../../lib/feedback'
import {
  linkScroll,
  markdownHeadings,
  previewHeadings,
  previewOffset,
  syncEnabled,
  type StudioView,
} from '../../lib/scrollSync'
import type { Format } from '../../lib/studioMarkdown'
import MarkdownView from '../blog/MarkdownView'
import type { EditorHandle } from './MarkdownEditor'
import { clockTime, type useArticleDraft } from './useArticleDraft'

const MarkdownEditor = lazy(() => import('./MarkdownEditor'))
const tools: [Format, string, typeof Bold][][] = [
  [
    ['h1', '一级标题', Heading1],
    ['h2', '二级标题', Heading2],
    ['h3', '三级标题', Heading3],
  ],
  [
    ['bold', '粗体', Bold],
    ['italic', '斜体', Italic],
    ['strike', '删除线', Strikethrough],
    ['quote', '引用', Quote],
  ],
  [
    ['inline', '行内代码', Code2],
    ['code', '代码块', SquareCode],
    ['table', '表格模板', Table2],
    ['divider', '分割线', Minus],
  ],
  [
    ['unordered', '无序列表', List],
    ['ordered', '有序列表', ListOrdered],
    ['task', '任务列表', ListChecks],
  ],
  [
    ['link', '插入链接', Link2],
    ['mermaid', 'Mermaid 图表', GitFork],
  ],
]
const shortcuts: Partial<Record<Format, string>> = { bold: 'B', italic: 'I', link: 'K' }
const views = [
  ['edit', '仅编辑', PenLine],
  ['split', '分栏', Columns2],
  ['preview', '仅预览', Eye],
] as const
const narrowQuery = '(max-width: 910px)'
const placeholder = '## 从一行文字开始\n\n写下第一段手记，或把截图直接粘贴到编辑区。'

type Props = {
  model: ReturnType<typeof useArticleDraft>
  token: string
  active: boolean
  focus: boolean
  toggleFocus: () => void
}

export default function EditorWorkspace({ model, token, active, focus, toggleFocus }: Props) {
  const { draft, epoch, busy, readOnly, update, begin, end, loadMarkdown, setMessage, status, savedAt } =
    model
  const [narrow, setNarrow] = useState(() => matchMedia(narrowQuery).matches)
  const [layout, setLayout] = useState<StudioView>('split')
  const view = narrow && layout === 'split' ? 'edit' : layout
  const [sync, setSync] = useState(true)
  const [outline, setOutline] = useState(false)
  const [drag, setDrag] = useState(false)
  const [editor, setEditor] = useState<EditorHandle | null>(null)
  const preview = useRef<HTMLDivElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const outlineBox = useRef<HTMLDivElement>(null)
  const jumpingUntil = useRef(0)
  const text = draft.content_md
  const headings = useMemo(() => markdownHeadings(text), [text])
  const headingRef = useRef(headings)
  const previousView = useRef(view)
  useEffect(() => {
    headingRef.current = headings
  }, [headings])
  const count = useMemo(() => words(text), [text])
  const lines = useMemo(() => text.split('\n').length, [text])
  useEffect(() => {
    const media = matchMedia(narrowQuery)
    const change = () => setNarrow(media.matches)
    media.addEventListener('change', change)
    return () => media.removeEventListener('change', change)
  }, [])
  useEffect(() => {
    const page = preview.current
    const previous = previousView.current
    previousView.current = view
    if (!editor || !page || !active || !syncEnabled(view, sync)) return
    // 从单栏返回时以刚阅读的一侧为准。输入只更新锚点来源，无需逐字拆挂监听。
    return linkScroll(
      editor.scroller,
      page,
      () => headingRef.current.map((h) => editor.lineTop(h.line)),
      () => performance.now() < jumpingUntil.current,
      previous === 'preview' ? 'preview' : previous === 'edit' ? 'editor' : undefined,
    )
  }, [active, editor, view, sync])
  useEffect(() => {
    setOutline(false)
  }, [epoch, active])
  useEffect(() => {
    if (preview.current) preview.current.scrollTop = 0
  }, [epoch])
  useEffect(() => {
    if (!outline) return
    const outside = (event: PointerEvent) => {
      if (!outlineBox.current?.contains(event.target as Node)) setOutline(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !document.querySelector('dialog[open]')) setOutline(false)
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [outline])

  function goTo(index: number) {
    const behavior = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'
    jumpingUntil.current = performance.now() + (behavior === 'smooth' ? 900 : 100)
    if (view !== 'preview') editor?.jump(headings[index].line, behavior)
    const page = preview.current
    if (page && view !== 'edit') {
      const heading = previewHeadings(page)[index]
      if (heading) page.scrollTo({ top: previewOffset(page, heading), behavior })
    }
    setOutline(false)
    outlineBox.current?.querySelector('button')?.focus({ preventScroll: true })
  }

  async function addImages(files: File[], point?: { x: number; y: number }) {
    if (!editor || !files.length || !begin('upload')) return
    const range = editor.rangeAt(point)
    const uploaded: UploadResult[] = []
    const refs: string[] = []
    try {
      for (const file of files) {
        const image = await upload(file, token)
        uploaded.push(image)
        const alt =
          file.name
            .replace(/\.[^.]+$/, '')
            .replace(/[\[\]\\\r\n]/g, '')
            .trim() || '配图'
        refs.push('![' + alt + '](' + image.url + ')')
      }
    } catch (e) {
      setMessage(errorText(e))
    } finally {
      if (refs.length) {
        editor.insertImages(range, refs.join('\n'))
        notify('已插入 ' + refs.length + ' 张图片', 'note', uploadSummary(uploaded))
      }
      end()
    }
  }
  function drop(event: DragEvent) {
    setDrag(false)
    const files = Array.from(event.dataTransfer.files)
    if (!files.length) return
    event.preventDefault()
    event.stopPropagation()
    if (files.some((f) => /\.md$/i.test(f.name))) void loadMarkdown(files)
    else void addImages(files, { x: event.clientX, y: event.clientY })
  }

  return (
    <div className="editor-workspace" data-view={view}>
      <div className="work-controls">
        <div className="view-picker" role="group" aria-label="编辑器布局">
          {views.map(([id, label, Icon]) =>
            id === 'split' && narrow ? null : (
              <button
                key={id}
                type="button"
                aria-label={label}
                aria-pressed={view === id}
                onClick={() => setLayout(id)}
              >
                <Icon size={15} />
                {narrow ? label.replace('仅', '') : label}
              </button>
            ),
          )}
        </div>
        <div className="view-actions">
          {view === 'split' && (
            <button type="button" aria-pressed={sync} onClick={() => setSync(!sync)}>
              {sync ? <Link2 size={16} /> : <Link2Off size={16} />}滚动同步
            </button>
          )}
          <div className="editor-outline" ref={outlineBox}>
            <button
              type="button"
              aria-expanded={outline}
              aria-controls="studio-outline"
              onClick={() => setOutline(!outline)}
            >
              <ListTree size={16} />
              大纲
            </button>
            <nav aria-label="文章大纲" id="studio-outline" hidden={!outline}>
              <header>
                <strong>文章大纲</strong>
                <small>{headings.length} 节</small>
                <button type="button" aria-label="收起大纲" onClick={() => setOutline(false)}>
                  <X size={15} />
                </button>
              </header>
              {!headings.length && <p>添加 Markdown 标题后，这里会生成目录。</p>}
              {headings.map((h, i) => (
                <button
                  key={h.line}
                  type="button"
                  onClick={() => goTo(i)}
                  style={{ paddingInlineStart: 10 + (h.level - 1) * 10 }}
                >
                  <span>{h.title}</span>
                  <small>L{h.line}</small>
                </button>
              ))}
            </nav>
          </div>
          <button
            className="focus-switch"
            type="button"
            aria-label={focus ? '退出全屏' : '全屏专注'}
            aria-pressed={focus}
            title={focus ? '退出全屏 (Esc)' : '全屏专注'}
            onClick={toggleFocus}
          >
            {focus ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
            {narrow ? (focus ? '退出' : '专注') : focus ? '退出全屏' : '全屏专注'}
          </button>
        </div>
      </div>
      <div className="format-tools" role="toolbar" aria-label="插入语法" hidden={view === 'preview'}>
        {tools.map((group) => (
          <div key={group[0][0]}>
            {group.map(([action, label, Icon]) => (
              <button
                key={action}
                type="button"
                disabled={readOnly || !editor}
                aria-label={label}
                title={shortcuts[action] ? label + ' (Ctrl / ⌘ + ' + shortcuts[action] + ')' : label}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => editor?.format(action)}
              >
                <Icon size={17} />
              </button>
            ))}
          </div>
        ))}
        <button
          type="button"
          className="media-action"
          aria-label="插入图片"
          title="上传图片或 Ctrl + V 粘贴"
          disabled={!!busy || !editor}
          onClick={() => picker.current?.click()}
        >
          <ImagePlus size={17} />
          <span>图片</span>
        </button>
        <input
          ref={picker}
          hidden
          type="file"
          multiple
          accept="image/png,image/jpeg,image/webp,image/gif"
          onChange={(e) => {
            void addImages(Array.from(e.target.files || []))
            e.target.value = ''
          }}
        />
        <small>可拖入 .md 或粘贴图片 · 每张 ≤ 8 MB</small>
      </div>
      <div className="writing-area">
        <div
          className="editor-pane"
          data-drag={drag}
          hidden={view === 'preview'}
          onPasteCapture={(e) => {
            const files = Array.from(e.clipboardData.files)
            if (!files.length) return
            e.preventDefault()
            e.stopPropagation()
            void addImages(files)
          }}
          onDragOverCapture={(e) => {
            if (!e.dataTransfer.types.includes('Files')) return
            e.preventDefault()
            e.stopPropagation()
            setDrag(true)
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDrag(false)
          }}
          onDropCapture={drop}
        >
          <div className="pane-label">
            <i />
            MARKDOWN <span>编辑区</span>
          </div>
          <Suspense
            fallback={
              <div className="editor-loading" role="status">
                正在载入编辑器…
              </div>
            }
          >
            <MarkdownEditor
              key={epoch}
              onReady={setEditor}
              initial={text}
              readOnly={readOnly}
              onChange={(content_md) => update({ content_md })}
            />
          </Suspense>
        </div>
        <div className="preview-pane" hidden={view === 'edit'}>
          <div className="pane-label">
            <i />
            PREVIEW <span>实时预览</span>
          </div>
          <div
            className="preview-page"
            data-preset={draft.style_preset}
            ref={preview}
            role="region"
            aria-label="文章实时预览"
            tabIndex={0}
          >
            <h2>{draft.title || '未命名的手记'}</h2>
            {draft.summary && <p className="lead-summary">{draft.summary}</p>}
            {draft.cover && /^\/(?!\/)|^https?:\/\//.test(draft.cover) && (
              <img className="article-cover" src={draft.cover} alt="封面预览" />
            )}
            <MarkdownView text={text || placeholder} preset={draft.style_preset} />
          </div>
        </div>
      </div>
      <footer className="editor-status">
        <span>
          {count} 字 · {lines} 行 · 约 {Math.max(1, Math.ceil(count / 350))} 分钟
        </span>
        <span role="status">
          {status}
          {savedAt ? ' · ' + clockTime(savedAt) : ''}
        </span>
      </footer>
    </div>
  )
}
