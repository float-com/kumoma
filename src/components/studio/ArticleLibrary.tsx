import { siteDate, siteDateTime } from '../../lib/siteDate.ts'
import { useState } from 'react'
import { ArrowUpRight, BookOpen, FileText, FileUp, PencilLine, Plus, Search, Trash2 } from 'lucide-react'
import { presets, type Article, type EditorEntry } from '../../lib/api'
import { readUrl } from '../../lib/articles'
import { statusLabels } from '../../lib/studioSnapshots'
import type { ArticleModel } from './useArticleDraft'

type Filter = 'all' | Article['status']
const filters: [Filter, string][] = [
  ['all', '全部'],
  ['published', '已发布'],
  ['private', '仅自己可见'],
  ['draft', '草稿'],
]

function libraryColumns(entry: EditorEntry) {
  return entry.columns?.length ? entry.columns : [entry.category || '未分类']
}

export function MarkdownRetry({ model }: { model: ArticleModel }) {
  const { headerError, busy, loadMarkdown, dismissHeaderError } = model
  if (!headerError) return null
  return (
    <div className="markdown-retry" role="alert">
      <span>
        {headerError.file.name} · {headerError.message} 若开头是分隔线，可将全文作为正文导入。
      </span>
      <button type="button" className="more" disabled={!!busy} onClick={() => void loadMarkdown([headerError.file], true)}>
        按纯正文导入
      </button>
      <button type="button" className="more" disabled={!!busy} onClick={dismissHeaderError}>
        取消
      </button>
    </div>
  )
}

export function ImportMarkdown({ model, dropzone = false }: { model: ArticleModel; dropzone?: boolean }) {
  const [drag, setDrag] = useState(false)
  return (
    <label
      className={'file-label ' + (dropzone ? 'import-zone' : 'import-shortcut')}
      data-drag={drag}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault()
          setDrag(true)
        }
      }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => {
        e.preventDefault()
        setDrag(false)
        void model.loadMarkdown(Array.from(e.dataTransfer.files))
      }}
    >
      <FileUp size={dropzone ? 30 : 16} />
      {dropzone ? '点击选择或拖入 .md 文件' : '导入本地 .md'}
      {dropzone && <small>Markdown · UTF-8 · 最大 2 MB</small>}
      <input
        type="file"
        aria-label="导入本地 .md"
        disabled={!!model.busy}
        accept=".md,text/markdown"
        onChange={(e) => {
          void model.loadMarkdown(Array.from(e.target.files || []))
          e.target.value = ''
        }}
      />
    </label>
  )
}

const batchSize = 30
type Props = {
  model: ArticleModel
  compact?: boolean
  suspended?: boolean
  hidden?: boolean
  open: (slug: string, preview?: boolean) => void
}
export default function ArticleLibrary({ model, open, compact = false, suspended, hidden }: Props) {
  const { entries, original, busy, loading, message, error, reload, remove } = model
  const [scope, setScope] = useState<Filter>('all')
  const [column, setColumn] = useState('')
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(batchSize)
  // 切走列表时保留筛选和分页，不生成隐藏行。正在写作时保留返回按钮的焦点锚点。
  if (suspended) return null
  const columns = [...new Set(entries.flatMap(libraryColumns))]
  const selectedColumn = columns.includes(column) ? column : ''
  const term = query.trim().toLowerCase()
  const shown = entries.filter(
    (p) =>
      (scope === 'all' || scope === p.status) &&
      (!selectedColumn || libraryColumns(p).includes(selectedColumn)) &&
      (!term || [p.title, p.slug, ...libraryColumns(p)].join(' ').toLowerCase().includes(term)),
  )
  return (
    <section
      hidden={hidden}
      aria-label={compact ? '快切文章' : '文章管理'}
      className={'article-library ' + (compact ? 'mini-library' : 'panel library-panel')}
    >
      <div className="library-head">
        {!compact && (
          <h2>
            文章库 <small>{entries.length} 篇</small>
          </h2>
        )}
        {!compact && <ImportMarkdown model={model} />}
        <button type="button" className="btn primary cut" onClick={() => open('')} disabled={!!busy}>
          <Plus size={17} />
          {compact ? '新建空白稿' : '写文章'}
        </button>
      </div>
      <div className="library-tools">
        <div className="library-filters" role="group" aria-label="文章状态">
          {filters.map(([id, label]) => (
            <button
              type="button"
              key={id}
              aria-label={label}
              aria-pressed={scope === id}
              onClick={() => {
                setScope(id)
                setLimit(batchSize)
              }}
            >
              {label}
              {!compact && (
                <small>
                  {id === 'all' ? entries.length : entries.filter((p) => p.status === id).length}
                </small>
              )}
            </button>
          ))}
        </div>
        {(columns.length > 1 || selectedColumn) && (
          <select aria-label="筛选专栏" value={selectedColumn} onChange={(e) => {
            setColumn(e.target.value)
            setLimit(batchSize)
          }}>
            <option value="">全部专栏</option>
            {columns.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
        )}
        <label className="library-search">
          <Search size={16} />
          <input
            type="search"
            placeholder="搜索标题、专栏或 Slug"
            aria-label="搜索文章"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setLimit(batchSize)
            }}
          />
        </label>
      </div>
      {error && (
        <p role="alert">
          {error}{' '}
          <button className="more" type="button" onClick={reload}>
            重试
          </button>
        </p>
      )}
      {!compact && message && <p role="alert">{message}</p>}
      {!compact && <MarkdownRetry model={model} />}
      {loading && <p role="status">正在读取文章…</p>}
      {!loading && !error && !shown.length && (
        <div className="library-blank">
          <FileText size={compact ? 26 : 36} strokeWidth={1.3} />
          <strong>{entries.length ? '没有匹配的文章' : '还没有在线文章'}</strong>
          {!compact && !entries.length && <p>从「写文章」开始，也可以导入已有的 Markdown 手记。</p>}
          {!!entries.length && (
            <button
              type="button"
              className="more"
              onClick={() => {
                setQuery('')
                setScope('all')
                setColumn('')
                setLimit(batchSize)
              }}
            >
              清除筛选
            </button>
          )}
        </div>
      )}
      <ul className="library-list">
        {shown.slice(0, limit).map((p) => {
          const published = p.status === 'published'
          return (
            <li key={p.id} aria-current={compact && original === p.slug ? 'true' : undefined}>
              <button
                type="button"
                className="entry-title"
                onClick={() => open(p.slug)}
                disabled={!!busy}
                title={p.title}
              >
                <strong>{p.title}</strong>
                <span>
                  <b data-published={published} data-private={p.status === 'private'}>{statusLabels[p.status]}</b>
                  <time dateTime={p.updated_at}>{siteDate(p.updated_at)}</time>
                  {!compact && (
                    <>
                      {presets[p.style_preset]}
                      <code>{p.slug}</code>
                    </>
                  )}
                  {p.has_source && <small>静态归档</small>}
                </span>
                {!compact && p.columns?.length ? <small className="library-columns">{p.columns.join(' · ')}</small> : null}
              </button>
              {!compact && (
                <>
                  <button type="button" className="more" onClick={() => open(p.slug)} disabled={!!busy}>
                    <PencilLine size={15} />
                    编辑
                  </button>
                  {published ? (
                    <a className="more" target="_blank" rel="noopener" href={readUrl(p.slug)}>
                      阅读 <ArrowUpRight size={15} />
                    </a>
                  ) : (
                    <button
                      type="button"
                      className="more"
                      title="在写作台预览"
                      onClick={() => open(p.slug, true)}
                      disabled={!!busy}
                    >
                      <BookOpen size={15} />
                      工作台预览
                    </button>
                  )}
                  {p.status === 'private' && (
                    // 管理员会话仅保存在当前标签页。
                    <a className="more" href={readUrl(p.slug) + '&preview=studio'}>
                      阅读页打开 <ArrowUpRight size={15} />
                    </a>
                  )}
                </>
              )}
              <button
                type="button"
                className="more row-remove"
                aria-label={compact ? '删除《' + p.title + '》' : '删除'}
                disabled={!!busy}
                title={'删除此版本 · ' + siteDateTime(p.updated_at)}
                onClick={() => void remove(p)}
              >
                <Trash2 size={15} />
                {!compact && '删除'}
              </button>
            </li>
          )
        })}
      </ul>
      {shown.length > limit && (
        <div className="desk-pagination">
          <button type="button" className="more" onClick={() => setLimit(limit + batchSize)}>
            加载更多（剩余 {shown.length - limit} 篇）
          </button>
          <button type="button" className="more" onClick={() => setLimit(shown.length)}>展开全部</button>
        </div>
      )}
    </section>
  )
}
