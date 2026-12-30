import { siteDateTime } from '../../lib/siteDate.ts'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import { ArrowUpRight, ChevronLeft, CloudAlert, Crosshair, Save, Send } from 'lucide-react'
import { ApiError, errorText, upload, uploadSummary, type UploadResult, type Preset } from '../../lib/api'
import { words, readUrl } from '../../lib/articles'
import { imageReferrerPolicy } from '../../lib/mediaPolicy'
import { notify } from '../../lib/feedback'
import {
  linkScroll,
  markdownHeadings,
  previewHeadings,
  previewOffset,
  syncEnabled,
  type StudioView,
} from '../../lib/scrollSync'
import MarkdownView from '../blog/MarkdownView'
import { ThemeToggle } from '../layout/Preferences'
import type { EditorHandle, CursorPosition, HistoryState } from './MarkdownEditor'
import { MarkdownRetry } from './ArticleLibrary'
import EditorSidebar, { type Drawer } from './EditorSidebar'
import EditorToolbar, { downloadMarkdown } from './EditorToolbar'
import { clockTime, type ArticleModel } from './useArticleDraft'
import { lazyStudio } from './lazyStudio'

const MarkdownEditor = lazyStudio('MarkdownEditor', () => import('./MarkdownEditor'))
const narrowQuery = '(max-width: 910px)'
type UploadRequest = { files: File[]; point?: { x: number; y: number } } | { retry: 'original' | 'cursor' | 'end' }
type FailedUpload = { file: File; reason: string; slotId: number }
type Props = {
  model: ArticleModel
  token: string
  active: boolean
  initialView: StudioView
  preset: Preset
  open: (slug: string) => void
  back: () => void
  publish: (target?: 'draft') => void
}
export default function EditorWorkspace({
  model,
  token,
  active,
  initialView,
  preset,
  open,
  back,
  publish,
}: Props) {
  const {
    draft,
    titleLength,
    epoch,
    busy,
    readOnly,
    update,
    begin,
    end,
    loadMarkdown,
    status,
    savedAt,
    original,
    published,
    archived,
    snapshot,
    missing,
    choices,
    selectSnapshot,
    restore,
    discard,
    message,
    conflict,
    comparing,
    setComparing,
    save,
  } = model
  const [narrow, setNarrow] = useState(() => matchMedia(narrowQuery).matches)
  const [layout, setLayout] = useState<StudioView>(initialView)
  const view = narrow && layout === 'split' ? 'edit' : layout
  const [sync, setSync] = useState(true)
  const [drag, setDrag] = useState(false)
  const [failedUploads, setFailedUploads] = useState<FailedUpload[]>([])
  const [drawer, setDrawer] = useState<Drawer | null>(null)
  const [editor, setEditor] = useState<EditorHandle | null>(null)
  const [history, setHistory] = useState<HistoryState>({ canUndo: false, canRedo: false })
  const [cursor, setCursor] = useState<CursorPosition>({ line: 1, col: 1 })
  const preview = useRef<HTMLDivElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const toggle = useCallback((key: Drawer | null) => setDrawer((prev) => (prev === key ? null : key)), [])
  const jumpingUntil = useRef(0)
  const previousEpoch = useRef(epoch)
  const uploads = useRef<AbortController | null>(null)
  useLayoutEffect(() => {
    const controller = new AbortController()
    uploads.current = controller
    return () => controller.abort()
  }, [epoch])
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
    if (!active) return
    const sync = () => {
      document.dispatchEvent(new Event('kumoma:writer-music'))
    }
    sync()
    return sync
  }, [active])
  useEffect(() => {
    const media = matchMedia(narrowQuery)
    const change = () => setNarrow(media.matches)
    media.addEventListener('change', change)
    return () => media.removeEventListener('change', change)
  }, [])
  useEffect(() => {
    const page = preview.current
    if (!active) return
    if (!syncEnabled(view, sync)) {
      previousView.current = view
      return
    }
    // 等待懒加载的 CM6 就绪之后才消费上次单栏位置。
    if (!editor || !page) return
    const previous = previousView.current
    previousView.current = view
    // 从单栏返回时以刚阅读的一侧为准。输入只更新锚点来源，无需逐字拆挂监听。
    return linkScroll(
      editor.scroller,
      page,
      () => new Map(headingRef.current.map((h) => [h.line, editor.lineTop(h.line)])),
      () => performance.now() < jumpingUntil.current,
      previous === 'preview' ? 'preview' : previous === 'edit' ? 'editor' : undefined,
    )
  }, [active, editor, view, sync])

  useEffect(() => {
    if (previousEpoch.current !== epoch) {
      previousEpoch.current = epoch
      setFailedUploads([])
      if (preview.current) preview.current.scrollTop = 0
      setDrawer(null)
      setLayout((current) => (current === 'preview' ? 'split' : current))
    }
  }, [epoch])
  function goTo(index: number) {
    const behavior = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'
    jumpingUntil.current = performance.now() + (behavior === 'smooth' ? 900 : 100)
    if (view !== 'preview') editor?.jump(headings[index].line, behavior)
    const page = preview.current
    if (page && view !== 'edit') {
      const heading = previewHeadings(page).get(headings[index].line)
      if (heading) page.scrollTo({ top: previewOffset(page, heading), behavior })
    }
    if (narrow) setDrawer(null)
  }
  const positionLost = failedUploads.some(({ slotId }) => editor?.imageSlotLost(slotId))
  async function addImages(request: UploadRequest) {
    const signal = uploads.current?.signal
    if (!signal || signal.aborted) return
    const retry = 'retry' in request
    const files = retry ? failedUploads.map(({ file }) => file) : request.files
    if (!files.length) return
    if (!editor) {
      notify('编辑器尚未就绪', 'warning', '请在编辑器加载后重新插入图片。')
      return
    }
    if (retry && request.retry === 'original' && failedUploads.some(({ slotId }) => editor.imageSlotLost(slotId))) return
    if (!begin('upload')) return
    try {
      if (view === 'preview') setLayout(narrow ? 'edit' : 'split')
      if (narrow) setDrawer(null)
      if (retry && request.retry !== 'original') editor.relocateImages(request.retry)
      const ids = retry
        ? failedUploads.map(({ slotId }) => slotId)
        : editor.reserveImages(files.length, request.point)
      const uploaded: UploadResult[] = []
      const refs = new Map<number, string>()
      const failed: typeof failedUploads = []
      for (const [i, file] of files.entries()) {
        try {
          const image = await upload(file, token, signal)
          if (signal.aborted) return
          uploaded.push(image)
          const alt =
            file.name
              .replace(/\.[^.]+$/, '')
              .replace(/[\[\]\\\r\n]/g, '')
              .trim() || '配图'
          refs.set(ids[i], '![' + alt + '](' + image.url + ')')
        } catch (e) {
          if (signal.aborted) return
          failed.push({ file, slotId: ids[i], reason: errorText(e) })
          if (e instanceof ApiError && e.status === 401) {
            for (let j = i + 1; j < files.length; j++)
              failed.push({ file: files[j], slotId: ids[j], reason: '登录失效，未上传' })
            break
          }
        }
      }
      if (refs.size) {
        editor.insertImages(refs, retry)
        notify('已插入 ' + refs.size + ' 张图片', 'note', uploadSummary(uploaded))
      }
      // 插入正文会清空常规消息，失败队列独立保留，手动重试只提交失败项。
      setFailedUploads((prev) => retry ? failed : [...prev, ...failed])
    } finally {
      end()
    }
  }
  function receiveFiles(files: File[], point?: { x: number; y: number }) {
    if (files.some((file) => /\.md$/i.test(file.name))) void loadMarkdown(files)
    else void addImages({ files, point })
  }
  function drop(event: DragEvent) {
    setDrag(false)
    const files = Array.from(event.dataTransfer.files)
    if (!files.length) return
    event.preventDefault()
    event.stopPropagation()
    receiveFiles(files, { x: event.clientX, y: event.clientY })
  }

  const pending = !!busy
  const locked = !editor || readOnly
  const titled = draft.title.trim()
  const privatePost = draft.status === 'private'
  const draftAction = published ? '转为草稿' : privatePost ? '保存私密稿' : '保存草稿'
  const state = published ? '已发布' : privatePost ? '仅自己可见' : original ? '已存草稿' : '新草稿'
  const timestamp = savedAt ? ' · ' + clockTime(savedAt) : ''
  function withEditor(action: (target: EditorHandle) => void) {
    if (!editor || readOnly) return
    if (narrow) setDrawer(null)
    if (view === 'preview') {
      setLayout(narrow ? 'edit' : 'split')
      requestAnimationFrame(() => action(editor))
    } else action(editor)
  }
  return (
    <section className="editor-workspace" aria-label="文章编辑器" data-view={view}>
      <header className="writer-head">
        <img src="/images/placeholders/seal.svg" width="30" height="30" alt="云隙" />
        <button className="writer-back" aria-label="返回" type="button" onClick={back} disabled={pending}>
          <ChevronLeft size={17} />
          <span>返回</span>
        </button>
        <label className="writer-title">
          <input
            aria-label="文章标题"
            name="title"
            placeholder="文章标题"
            aria-describedby="writer-title-rule"
            aria-invalid={titleLength > 150}
            value={draft.title}
            readOnly={readOnly}
            onChange={(e) => update({ title: e.target.value })}
          />
          <small id="writer-title-rule">
            <span>{titleLength} 字</span>
            <span>1–150 字</span>
          </small>
        </label>
          <span className="writer-state" data-published={published} data-private={privatePost}>
          {state}
        </span>
        {published && (
          <a
            className="writer-read"
            target="_blank"
            rel="noopener"
            href={readUrl(original)}
            aria-label="阅读"
          >
            <span>阅读</span>
            <ArrowUpRight size={15} />
          </a>
        )}
        {active && <div className="writer-music" />}
        <ThemeToggle />
      </header>
      <div className="writer-shelf">
        <EditorToolbar
          draft={draft}
          view={view}
          narrow={narrow}
          history={history}
          locked={locked}
          busy={pending}
          setLayout={setLayout}
          format={(action) => withEditor((cm) => cm.format(action))}
          travel={(key) => withEditor((cm) => cm[key]())}
          styleOpen={drawer === 'styles'}
          style={() => toggle('styles')}
          chooseImage={() => picker.current?.click()}
          importFile={() => setDrawer('import')}
          create={() => open('')}
        />
        <input
          ref={picker}
          hidden
          multiple
          type="file"
          aria-label="插入图片"
          accept="image/png,image/jpeg,image/webp,image/gif"
          onChange={(e) => {
            void addImages({ files: Array.from(e.target.files || []) })
            e.target.value = ''
          }}
        />
        {drawer !== 'import' && <MarkdownRetry model={model} />}
        {failedUploads.length > 0 && (
          <div className="recovery-bar upload-failures" role="alert">
            <ul>
              {failedUploads.map(({ file, reason, slotId }) => (
                <li key={slotId}>
                  {file.name} · {reason}{editor?.imageSlotLost(slotId) && ' · 原位置已删'}
                </li>
              ))}
            </ul>
            {positionLost ? (
              <>
                <button type="button" disabled={pending || !editor} onClick={() => void addImages({ retry: 'cursor' })}>
                  插到光标后
                </button>
                <button type="button" disabled={pending || !editor} onClick={() => void addImages({ retry: 'end' })}>
                  插到文末
                </button>
              </>
            ) : (
              <button type="button" disabled={pending || !editor} onClick={() => void addImages({ retry: 'original' })}>
                重试失败项 ({failedUploads.length})
              </button>
            )}
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                editor?.clearImages()
                setFailedUploads([])
              }}
            >
              忽略
            </button>
          </div>
        )}
        {snapshot && (
          <div className="recovery-bar" role="status">
            <CloudAlert size={16} />
            {choices.length > 1 ? (
              <select
                aria-label="选择要恢复的快照"
                value={choices.indexOf(snapshot)}
                onChange={(e) => selectSnapshot(choices[Number(e.target.value)])}
              >
                {choices.map((item, index) => (
                  <option key={item.instanceId ?? index} value={index}>
                    {item.draft.title || '未命名'} · {siteDateTime(item.savedAt)}
                  </option>
                ))}
              </select>
            ) : (
              <span title={snapshot.draft.title}>
                发现本地快照 · {snapshot.draft.title} <time>{siteDateTime(snapshot.savedAt)}</time>
              </span>
            )}
            <button type="button" disabled={pending} onClick={() => restore(snapshot)}>
              恢复本地快照
            </button>
            <button type="button" disabled={pending} onClick={discard}>
              {model.canDiscardSnapshot ? '丢弃快照' : '暂不恢复'}
            </button>
            {!model.canDiscardSnapshot && (
              <button type="button" disabled={pending} onClick={model.deleteSnapshot}>
                删除快照
              </button>
            )}
          </div>
        )}
        {missing && (
          <div className="recovery-bar missing-post" role="alert">
            <CloudAlert size={16} />
            <span>远端文章已改名或删除</span>
            <button type="button" disabled={pending} onClick={() => void save('draft', 'copy')}>
              另存为新草稿
            </button>
            <button type="button" onClick={() => downloadMarkdown(draft)}>
              导出 Markdown
            </button>
            <button type="button" disabled={pending} onClick={() => void model.reload()}>
              刷新列表
            </button>
          </div>
        )}
        {conflict && !comparing && (
          <div className="recovery-bar" role="alert">
            <CloudAlert size={16} />
            <span>版本冲突，自动保存已暂停。</span>
            <button type="button" onClick={() => setComparing(true)}>
              核对版本
            </button>
          </div>
        )}
      </div>
      <div className="writer-body" data-expanded={!!drawer}>
        <div className="writing-area" inert={narrow && !!drawer}>
          <div
            className="editor-pane"
            hidden={view === 'preview'}
            data-drag={drag}
            onPasteCapture={(e) => {
              const files = Array.from(e.clipboardData.files)
              if (!files.length) return
              e.preventDefault()
              e.stopPropagation()
              receiveFiles(files)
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
            <MarkdownEditor
              key={epoch}
              initial={text}
              exportDraft={() => downloadMarkdown(draft)}
              onReady={setEditor}
              readOnly={readOnly}
              onChange={(content_md) => update({ content_md })}
              onCursor={setCursor}
              onHistory={setHistory}
            />
          </div>
          <div
            className="preview-page"
            hidden={view === 'edit'}
            ref={preview}
            data-preset={preset}
            role="region"
            aria-label="文章实时预览"
            tabIndex={0}
          >
            {titled && <h1>{draft.title}</h1>}
            {draft.cover && /^\/(?!\/)|^https?:\/\//.test(draft.cover) && (
              <img className="article-cover" alt="封面预览" src={draft.cover} referrerPolicy={imageReferrerPolicy(draft.cover)} />
            )}
            {!titled && !text && !draft.cover && <p className="empty-preview">实时预览</p>}
            <MarkdownView text={text} preset={preset} />
          </div>
          {view === 'split' && (
            <button
              type="button"
              aria-label="滚动同步"
              className="sync-target"
              aria-pressed={sync}
              title={sync ? '关闭滚动同步' : '开启滚动同步'}
              onClick={() => setSync(!sync)}
            >
              <Crosshair size={17} />
            </button>
          )}
        </div>
        <EditorSidebar
          model={model}
          drawer={drawer}
          narrow={narrow}
          headings={headings}
          toggle={toggle}
          pick={(slug) => {
            if (slug && slug === original) setDrawer(null)
            else open(slug)
          }}
          jump={goTo}
          insert={(snippet) => withEditor((cm) => cm.insertSnippet(snippet))}
          disabled={locked}
          showPreview={() => {
            if (narrow) {
              setLayout('preview')
              setDrawer(null)
            } else if (view === 'edit') setLayout('split')
          }}
        />
      </div>
      <footer className="editor-status">
        {message && <p role="alert">{message}</p>}
        <div className="writer-metrics">
          <div>
            <b>Markdown</b>
            <span>{count} 字</span>
            <span>{lines} 行</span>
            <span className="cursor-position" aria-label={'当前行 ' + cursor.line + '，当前列 ' + cursor.col}>
              <span>当前行 </span>
              {cursor.line}
              <span>，当前列 </span>
              {cursor.col}
            </span>
          </div>
          {!message && (
            <p role="status">
              <span>约 {Math.max(1, Math.ceil(count / 350))} 分钟阅读 · </span>
              {status}
              {timestamp}
            </p>
          )}
        </div>
        <div className="writer-actions">
          <button
            className="btn outline"
            type="button"
            title={archived ? '静态归档不能转为草稿' : draftAction}
            disabled={archived || pending || missing}
            onClick={() => (published ? publish('draft') : void save(privatePost ? 'private' : 'draft'))}
          >
            <Save size={16} />
            {draftAction}
          </button>
          <button
            className="btn primary cut"
            type="button"
            disabled={pending || missing}
            onClick={() => publish()}
          >
            <Send size={16} />
            {published ? '更新发布' : privatePost ? '发布设置' : '发布文章'}
          </button>
        </div>
      </footer>
    </section>
  )
}
