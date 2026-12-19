import { useRef, useState } from 'react'
import {
  ArrowUpRight,
  Bold,
  Braces,
  Code2,
  Eye,
  FilePlus2,
  FileUp,
  GitFork,
  Heading2,
  ImagePlus,
  Italic,
  Link2,
  PencilLine,
  Quote,
  Save,
  Send,
  Trash2,
} from 'lucide-react'
import {
  api,
  errorText,
  presets,
  upload,
  uploadSummary,
  type UploadResult,
  type Article,
  type EditorEntry,
  type Preset,
  type PublishedPost,
} from '../../lib/api'
import { notify } from '../../lib/feedback'
import { useRemote } from '../../lib/remote'
import { words, readUrl, validSlug } from '../../lib/articles'
import { projects } from '../../config/projects'
import MarkdownView from '../blog/MarkdownView'

const blank: Article = {
  title: '',
  slug: '',
  category: '随笔',
  summary: '',
  tags: [],
  style_preset: 'paper',
  content_md: '',
  series: null,
  series_order: null,
  related_projects: [],
  cover: null,
  status: 'draft',
  migrated_from: null,
  original_url: null,
}
const tools = [
  { label: '二级标题', icon: Heading2, prefix: '\n## ', example: '标题', suffix: '\n' },
  { label: '粗体', icon: Bold, prefix: '**', example: '重点', suffix: '**' },
  { label: '斜体', icon: Italic, prefix: '*', example: '斜体', suffix: '*' },
  { label: '引用', icon: Quote, prefix: '\n> ', example: '一句话', suffix: '\n' },
  { label: '链接', icon: Link2, prefix: '[', example: '链接文字', suffix: '](https://)' },
  { label: '代码块', icon: Code2, prefix: '\n```python\n', example: 'print("Kumoma")', suffix: '\n```\n' },
  {
    label: 'Mermaid 图表',
    icon: GitFork,
    prefix: '\n```mermaid\n',
    example: 'flowchart LR\n  A[Astro] --> B[FastAPI]\n  B --> C[(SQLite)]',
    suffix: '\n```\n',
  },
]
const collection = '/api/studio/posts'
const placeholder = '## 从一行文字开始\n\n写下第一段手记，或把截图直接粘贴到左侧编辑区。'
type Props = { token: string; dirty: boolean; setDirty: (dirty: boolean) => void }

export default function ArticleEditor({ token, dirty, setDirty }: Props) {
  const { data: entries = [], reload, error } = useRemote<EditorEntry[]>(collection, token)
  const [draft, setDraft] = useState(blank)
  const [tags, setTags] = useState('')
  const [original, setOriginal] = useState('')
  const [busy, setBusy] = useState('')
  const [message, setMessage] = useState('')
  const [importDrag, setImportDrag] = useState(false)
  const [drag, setDrag] = useState(false)
  const editor = useRef<HTMLTextAreaElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const count = words(draft.content_md)
  const current = entries.find((p) => p.slug === original)
  const update = (changes: Partial<Article>) => {
    setDraft((prev) => ({ ...prev, ...changes }))
    setDirty(true)
  }
  const reset = (p: Article = blank) => {
    // 只提交可写表单字段，服务端返回的点赞数、时间戳等元数据保留在服务器。
    const fields = { ...blank }
    function copyField<K extends keyof Article>(key: K) {
      fields[key] = p[key]
    }
    for (const key of Object.keys(blank) as (keyof Article)[]) copyField(key)
    setDraft(fields)
    setTags(p.tags.join('，'))
    setOriginal(p.slug)
    setDirty(false)
    setMessage('')
  }

  async function edit(slug: string) {
    if (busy || (dirty && !confirm('放弃尚未保存的更改？'))) return
    if (!slug) {
      reset()
      return
    }
    setBusy('载入中…')
    try {
      reset(await api<PublishedPost>(collection + '/' + encodeURIComponent(slug), { token }))
      window.scrollTo({ top: 0 })
    } catch (e) {
      setMessage(errorText(e))
    } finally {
      setBusy('')
    }
  }
  async function save(status: Article['status']) {
    if (busy) return
    const slug = draft.slug.trim()
    if (!draft.title.trim() || !slug) {
      setMessage('请填写标题和 Slug。')
      return
    }
    if (!validSlug(slug)) {
      setMessage('Slug 可含汉字、小写字母、数字、下划线和短横线，请用汉字或字母数字开头。')
      return
    }
    if (status === 'published' && !draft.content_md.trim()) {
      setMessage('发布前请写一点正文。')
      return
    }
    if (
      status === 'draft' &&
      current?.status === 'published' &&
      !confirm('转为草稿后，公开页面将不再展示这篇在线文章。继续吗？')
    )
      return
    const body: Article = {
      ...draft,
      slug,
      status,
      category: draft.category.trim() || '随笔',
      tags: tags
        .split(/[,，、]/)
        .map((s) => s.trim())
        .filter(Boolean),
    }
    setBusy('正在保存…')
    setMessage('')
    try {
      const saved = await api<PublishedPost>(
        collection + (original ? '/' + encodeURIComponent(original) : ''),
        {
          token,
          body,
          method: original ? 'PUT' : 'POST',
        },
      )
      reset(saved)
      notify(status === 'published' ? '文章已发布' : '草稿已保存', 'note', saved.title)
      await reload()
    } catch (e) {
      setMessage(errorText(e))
    } finally {
      setBusy('')
    }
  }
  async function remove(p: EditorEntry) {
    const note = p.has_source ? '静态归档及其评论将保留。' : '文章评论也会一起删除，无法恢复。'
    if (busy || !confirm('确认删除《' + p.title + '》的在线版本？' + note)) return
    setBusy('删除中…')
    try {
      await api(collection + '/' + encodeURIComponent(p.slug), { token, method: 'DELETE' })
      if (original === p.slug) reset()
      notify('在线版本已删除', 'note')
      await reload()
    } catch (e) {
      setMessage(errorText(e))
    } finally {
      setBusy('')
    }
  }

  function insert(prefix: string, example: string, suffix: string) {
    const field = editor.current!
    const start = field.selectionStart
    const text = field.value.substring(start, field.selectionEnd) || example
    field.setRangeText(prefix + text + suffix, start, field.selectionEnd, 'end')
    update({ content_md: field.value })
    field.focus()
    field.setSelectionRange(start + prefix.length, start + prefix.length + text.length)
  }
  async function loadMarkdown(files: File[]) {
    if (busy || !files.length) return
    if (files.length !== 1 || !/\.md$/i.test(files[0].name)) {
      setMessage('请一次选择一个 .md 文件。')
      return
    }
    if (dirty && !confirm('尚有未保存的内容。确定放弃更改，将文件导入为新草稿？')) return
    setBusy('正在读取 Markdown…')
    setMessage('')
    try {
      const { importMarkdown } = await import('../../lib/importMarkdown')
      const imported = await importMarkdown(files[0])
      setDraft(imported)
      setOriginal('')
      setTags(imported.tags.join('，'))
      setDirty(true)
      if (entries.some((entry) => entry.slug === imported.slug))
        setMessage('此 Slug 已存在，请修改后保存。原文章保持不变。')
      notify('已导入本地 Markdown', 'note', '已填入新草稿，确认内容后再保存。')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '读取文件失败，请检查 Markdown 内容。')
    } finally {
      setBusy('')
    }
  }

  async function addImages(files: File[]) {
    if (!files.length || busy) return
    const field = editor.current!
    const start = field.selectionStart,
      end = field.selectionEnd
    const refs: string[] = []
    const uploaded: UploadResult[] = []
    setBusy('正在上传图片…')
    setMessage('')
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
        field.setRangeText('\n' + refs.join('\n') + '\n', start, end, 'end')
        update({ content_md: field.value })
        field.focus()
        notify('已插入 ' + refs.length + ' 张图片', 'note', uploadSummary(uploaded))
      }
      setBusy('')
    }
  }
  return (
    <>
      <section className="panel editor-panel">
        <div className="editor-heading">
          <div className="code-label">
            <b>{original ? 'EDIT' : 'NEW'}</b>
            <span>//</span>
            {dirty
              ? '尚未保存'
              : current?.status === 'published'
                ? '已发布'
                : original
                  ? '已存草稿'
                  : '新建文章'}
          </div>
          <div className="actions">
            {current?.status === 'published' && (
              <a className="more" target="_blank" rel="noopener" href={readUrl(original)}>
                阅读
                <ArrowUpRight size={15} />
              </a>
            )}
            <button type="button" className="more" onClick={() => edit('')} disabled={!!busy}>
              <FilePlus2 size={16} />
              新建
            </button>
            <button
              type="button"
              className="btn outline"
              disabled={!!busy || current?.has_source}
              onClick={() => save('draft')}
            >
              <Save size={16} />
              存草稿
            </button>
            <button
              type="button"
              className="btn primary cut"
              disabled={!!busy}
              onClick={() => save('published')}
            >
              <Send size={16} />
              {current?.status === 'published' ? '更新文章' : '发布文章'}
            </button>
          </div>
        </div>
        <label
          className="file-label markdown-import"
          data-drag={importDrag}
          onDragOver={(e) => {
            if (!e.dataTransfer.types.includes('Files')) return
            e.preventDefault()
            setImportDrag(true)
          }}
          onDragLeave={() => setImportDrag(false)}
          onDrop={(e) => {
            e.preventDefault()
            setImportDrag(false)
            void loadMarkdown(Array.from(e.dataTransfer.files))
          }}
        >
          <FileUp size={17} /> 导入本地 .md
          <small>拖入 CSDN 或本地 Markdown 文件，载入为新草稿</small>
          <input
            aria-label="导入本地 .md"
            type="file"
            disabled={!!busy}
            accept=".md,text/markdown"
            onChange={(e) => {
              void loadMarkdown(Array.from(e.target.files || []))
              e.target.value = ''
            }}
          />
        </label>
        {message && (
          <p className="editor-message" role="alert">
            {message}
          </p>
        )}
        <fieldset className="article-fields" disabled={!!busy}>
          <label className="title-field">
            文章标题
            <input
              name="title"
              placeholder="给这篇手记起个名字"
              value={draft.title}
              maxLength={150}
              onChange={(e) => update({ title: e.target.value })}
            />
          </label>
          <label>
            Slug
            <input
              name="slug"
              placeholder="cloud-notes"
              maxLength={96}
              readOnly={current?.has_source}
              value={draft.slug}
              onChange={(e) => update({ slug: e.target.value.toLowerCase() })}
            />
          </label>
          <label>
            分类
            <input
              name="category"
              maxLength={32}
              value={draft.category}
              onChange={(e) => update({ category: e.target.value })}
            />
          </label>
          <label>
            标签
            <input
              name="tags"
              placeholder="用逗号分隔"
              value={tags}
              onChange={(e) => {
                setTags(e.target.value)
                setDirty(true)
              }}
            />
          </label>
          <label className="summary-field">
            摘要
            <input
              name="summary"
              placeholder="简短介绍这篇文章"
              maxLength={500}
              value={draft.summary}
              onChange={(e) => update({ summary: e.target.value })}
            />
          </label>
          <details className="extra-fields">
            <summary>专栏、关联作品与封面</summary>
            <div>
              <label>
                系列专栏
                <input
                  name="series"
                  value={draft.series ?? ''}
                  maxLength={80}
                  placeholder="专栏名称"
                  onChange={(e) => update({ series: e.target.value || null })}
                />
              </label>
              <label>
                篇序
                <input
                  name="seriesOrder"
                  type="number"
                  min="1"
                  max="100000"
                  value={draft.series_order ?? ''}
                  onChange={(e) => update({ series_order: e.target.value ? Number(e.target.value) : null })}
                />
              </label>
              <label>
                封面链接
                <input
                  name="cover"
                  value={draft.cover ?? ''}
                  placeholder="/uploads/… 或 https://"
                  onChange={(e) => update({ cover: e.target.value || null })}
                />
              </label>
            </div>
            <fieldset className="related-choices">
              <legend>关联作品</legend>
              {projects.map((p) => (
                <label key={p.slug}>
                  <input
                    type="checkbox"
                    value={p.slug}
                    checked={draft.related_projects.includes(p.slug)}
                    onChange={(e) =>
                      update({
                        related_projects: e.target.checked
                          ? [...draft.related_projects, p.slug]
                          : draft.related_projects.filter((s) => s !== p.slug),
                      })
                    }
                  />
                  {p.kind === 'game' ? p.subtitle : p.name}
                </label>
              ))}
            </fieldset>
          </details>
          <div className="style-picker" role="group" aria-label="文章背景风格">
            {(Object.keys(presets) as Preset[]).map((key) => (
              <button
                key={key}
                data-style={key}
                type="button"
                aria-pressed={key === draft.style_preset}
                onClick={() => update({ style_preset: key })}
              >
                <i />
                {presets[key]} <small>{key.toUpperCase()}</small>
              </button>
            ))}
          </div>
        </fieldset>
        <div className="writing-area">
          <div className="editor-pane" data-drag={drag}>
            <div className="editor-tools">
              <span>
                <Braces size={16} /> Markdown
              </span>
              <div role="toolbar" aria-label="插入语法">
                {tools.map((t) => (
                  <button
                    type="button"
                    key={t.label}
                    disabled={!!busy}
                    aria-label={t.label}
                    title={t.label}
                    onClick={() => insert(t.prefix, t.example, t.suffix)}
                  >
                    <t.icon size={17} />
                  </button>
                ))}
                <button
                  type="button"
                  disabled={!!busy}
                  aria-label="插入图片"
                  title="插入图片"
                  onClick={() => picker.current?.click()}
                >
                  <ImagePlus size={18} />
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
              </div>
            </div>
            <textarea
              ref={editor}
              aria-label="Markdown 正文"
              name="content_md"
              placeholder="开始写作…  支持 Ctrl+V 粘贴截图和拖放图片。"
              spellCheck="false"
              value={draft.content_md}
              maxLength={500000}
              readOnly={!!busy}
              onChange={(e) => update({ content_md: e.target.value })}
              onPaste={(e) => {
                const files = Array.from(e.clipboardData.files)
                if (files.length) {
                  e.preventDefault()
                  void addImages(files)
                }
              }}
              onDragOver={(e) => {
                if (e.dataTransfer.types.includes('Files')) {
                  e.preventDefault()
                  setDrag(true)
                }
              }}
              onDragLeave={() => setDrag(false)}
              onDrop={(e) => {
                setDrag(false)
                const files = Array.from(e.dataTransfer.files)
                if (files.length) {
                  e.preventDefault()
                  if (files.some((file) => /\.md$/i.test(file.name))) void loadMarkdown(files)
                  else void addImages(files)
                }
              }}
            />
            <small className="editor-foot" role="status">
              {busy || '可拖入 .md 或粘贴图片 · 每张 ≤ 8 MB'}
            </small>
          </div>
          <div className="preview-pane">
            <div className="editor-tools">
              <span>
                <Eye size={16} />
                实时预览
              </span>
              <small>
                {count} 字 · 约 {Math.max(1, Math.ceil(count / 350))} 分钟
              </small>
            </div>
            <div className="preview-page" data-preset={draft.style_preset}>
              <h2>{draft.title || '未命名的手记'}</h2>
              {draft.summary && <p className="lead-summary">{draft.summary}</p>}
              {draft.cover && /^\/(?!\/)|^https?:\/\//.test(draft.cover) && (
                <img className="article-cover" src={draft.cover} alt="封面预览" />
              )}
              <MarkdownView text={draft.content_md || placeholder} preset={draft.style_preset} />
            </div>
          </div>
        </div>
      </section>
      <section className="panel desk-list">
        <h2>
          文章库 <small>{entries.length} 篇</small>
        </h2>
        {error && (
          <p role="alert">
            {error} <button onClick={reload}>重试</button>
          </p>
        )}
        {!entries.length && !error && <p className="blank-row">这里会收录在线草稿与已发布的手记。</p>}
        {entries.map((p) => (
          <div className="desk-row" key={p.id}>
            <span className="chip">{p.status === 'published' ? '已发布' : '草稿'}</span>
            <div>
              <strong>{p.title}</strong>
              <small>
                {p.updated_at.slice(0, 10)} · {presets[p.style_preset]}{' '}
                {p.has_source ? ' · 仍有静态归档' : ''}
              </small>
            </div>
            <button className="more" disabled={!!busy} onClick={() => edit(p.slug)}>
              <PencilLine size={15} />
              编辑
            </button>
            <button className="more" disabled={!!busy} onClick={() => remove(p)}>
              <Trash2 size={15} />
              删除
            </button>
          </div>
        ))}
      </section>
    </>
  )
}
