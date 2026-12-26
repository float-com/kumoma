import { useEffect, useLayoutEffect, useState } from 'react'
import {
  ArrowUpRight,
  ChevronDown,
  CloudAlert,
  FilePlus2,
  FileUp,
  PencilLine,
  Save,
  Send,
  Trash2,
} from 'lucide-react'
import { presets, type Preset } from '../../lib/api'
import { readUrl } from '../../lib/articles'
import { projects } from '../../config/projects'
import { useArticleDraft, clockTime, type EditorProps } from './useArticleDraft'
import EditorWorkspace from './EditorWorkspace'
import VersionDialog from './VersionDialog'

export default function ArticleEditor(props: EditorProps) {
  const { dirty, token, active } = props
  const model = useArticleDraft(props)
  const {
    entries,
    reload,
    error,
    draft,
    original,
    tags,
    update,
    edit,
    save,
    remove,
    busy,
    readOnly,
    loadMarkdown,
    published,
    archived,
    message,
    status,
    savedAt,
    snapshot,
    restore,
    discard,
    version,
    conflict,
    comparing,
    setComparing,
    pull,
  } = model
  const [importDrag, setImportDrag] = useState(false)
  const [focus, setFocus] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  const [focusInfo, setFocusInfo] = useState(false)
  const showInfo = focus ? focusInfo : !collapsed

  useLayoutEffect(() => {
    if (!focus || !active) return
    const root = document.documentElement
    root.dataset.studioFocus = 'true'
    const clear = () => {
      delete root.dataset.studioFocus
    }
    document.addEventListener('astro:before-swap', clear)
    return () => {
      clear()
      document.removeEventListener('astro:before-swap', clear)
    }
  }, [focus, active])
  useEffect(() => {
    if (!active) return
    function shortcut(e: KeyboardEvent) {
      if (e.isComposing) return
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        if (!e.repeat && !document.querySelector('dialog[open]'))
          void save(published ? 'published' : 'draft')
      }
      if (e.key === 'Escape' && focus && !document.querySelector('dialog[open]')) setFocus(false)
    }
    window.addEventListener('keydown', shortcut, true)
    return () => window.removeEventListener('keydown', shortcut, true)
  }, [active, focus, published, save])

  return (
    <>
      <section className="panel editor-panel">
        <div className="editor-heading">
          <div className="editor-identity">
            <div className="code-label">
              <b>{original ? 'EDIT' : 'NEW'}</b>
              <span>//</span>
              {focus || collapsed ? (
                <strong>{draft.title || '未命名的手记'}</strong>
              ) : dirty ? (
                '尚未提交'
              ) : published ? (
                '已发布'
              ) : original ? (
                '已存草稿'
              ) : (
                '新建文章'
              )}
            </div>
            {focus && (
              <small>
                {status}
                {savedAt ? ' · ' + clockTime(savedAt) : ''}
              </small>
            )}
          </div>
          <div className="actions">
            {published && !focus && (
              <a className="more" target="_blank" rel="noopener" href={readUrl(original)}>
                阅读
                <ArrowUpRight size={15} />
              </a>
            )}
            {!focus && (
              <button
                type="button"
                className="more"
                onClick={() => {
                  setCollapsed(false)
                  void edit('')
                }}
                disabled={!!busy}
              >
                <FilePlus2 size={16} />
                新建
              </button>
            )}
            <button
              type="button"
              className="more info-toggle"
              aria-expanded={showInfo}
              aria-controls="post-info"
              onClick={() => (focus ? setFocusInfo(!focusInfo) : setCollapsed(!collapsed))}
            >
              {showInfo ? '收起信息' : '文章信息'}
              <ChevronDown size={14} />
            </button>
            <button
              type="button"
              className="btn outline"
              disabled={!!busy || archived}
              onClick={() => save('draft')}
              title={published ? '将文章转回草稿' : '存草稿 (Ctrl / ⌘ + S)'}
            >
              <Save size={16} />
              存草稿
            </button>
            <button
              type="button"
              className="btn primary cut"
              disabled={!!busy}
              onClick={() => save('published')}
              title={published ? '更新文章 (Ctrl / ⌘ + S)' : '发布文章'}
            >
              <Send size={16} />
              {published ? '更新文章' : '发布文章'}
            </button>
          </div>
        </div>
        {snapshot && (
          <div className="recovery-bar" role="status">
            <CloudAlert size={18} />
            <span>找到内容不同的本地快照 · {new Date(snapshot.savedAt).toLocaleString('zh-CN')}</span>
            <button type="button" className="more" disabled={!!busy} onClick={() => restore(snapshot)}>
              恢复本地快照
            </button>
            <button type="button" className="more" disabled={!!busy} onClick={discard}>
              丢弃快照
            </button>
          </div>
        )}
        {conflict && !comparing && (
          <div className="recovery-bar" role="alert">
            <CloudAlert size={18} />
            <span>版本冲突尚未解决，自动保存已暂停。</span>
            <button type="button" className="more" onClick={() => setComparing(true)}>
              核对版本
            </button>
          </div>
        )}
        {message && (
          <p className="editor-message" role="alert">
            {message}
          </p>
        )}
        <div id="post-info" hidden={!showInfo}>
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
          <fieldset className="article-fields" disabled={readOnly}>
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
                readOnly={archived}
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
                onChange={(e) => update({}, e.target.value)}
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
                    onChange={(e) =>
                      update({ series_order: e.target.value ? Number(e.target.value) : null })
                    }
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
        </div>
        <EditorWorkspace
          token={token}
          model={model}
          active={active}
          focus={focus}
          toggleFocus={() => {
            setFocusInfo(false)
            setFocus(!focus)
          }}
        />
        {conflict && comparing && active && (
          <VersionDialog
            key={conflict.server.updated_at}
            server={conflict.server}
            local={draft}
            intent={conflict.intent}
            version={version}
            message={conflict.message}
            error={message}
            busy={!!busy}
            close={() => setComparing(false)}
            pull={pull}
            overwrite={() => void save(conflict.intent, 'overwrite')}
          />
        )}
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
