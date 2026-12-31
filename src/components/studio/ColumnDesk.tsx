import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, ArrowUpRight, Check, ChevronDown, Pin, Plus, RefreshCw, Save } from 'lucide-react'
import { columnCovers, type ColumnCoverPreset } from '../../config/columnCovers'
import type { EditorEntry } from '../../lib/api'
import {
  defaultColumn,
  fallbackColumnCover,
  matchColumnCover,
  recommendColumnCover,
  themes,
  volumes,
  type Column,
  type Shelf,
  type Theme,
} from '../../lib/columns'
import { useRemote } from '../../lib/remote'
import { siteDate, siteDateTime } from '../../lib/siteDate'
import { VolumeLabel } from '../blog/ColumnCover'
import { Field, PictureField, urlIssue } from './SettingsFields'
import { columnData, moveColumn } from './columnOrder'
import type { SettingsProps } from './studioTabs'
import { useSiteSettings } from './useSiteSettings'
import '../../styles/studio-content.css'
import '../../styles/column-cover.css'
import '../../styles/studio-columns.css'

type StaticEntry = { title: string; slug: string; date: string; category: string; columns?: string[] }

export default function ColumnDesk(props: SettingsProps<'columns'>) {
  const state = useSiteSettings<Shelf>(props, () => ({ items: [] }))
  const { value, job, dirty, error, conflict, message, transfer } = state
  const local = useRemote<StaticEntry[]>('/static-posts.json')
  const online = useRemote<EditorEntry[]>('/api/studio/posts', props.token)
  const [selected, setSelected] = useState('')
  const [name, setName] = useState('')
  const [warning, setWarning] = useState('')
  const [syncTheme, setSyncTheme] = useState(true)
  const list = useRef<HTMLDivElement>(null)
  const pending = name.trim()
  const items = value?.items ?? []
  const books = useMemo(() => {
    const published = new Set(online.data?.filter((p) => p.status === 'published').map((p) => p.slug))
    const entries = [
      ...(local.data ?? [])
        .filter((p) => !published.has(p.slug))
        .map((p) => ({ ...p, date: siteDate(p.date) })),
      ...(online.data ?? []).map((p) => ({ ...p, date: siteDate(p.updated_at) })),
    ]
    return volumes(entries, value?.items, true)
  }, [value, local.data, online.data])
  const configured = new Set(items.map((item) => item.name))
  const ranked = books.filter((b) => b.published || configured.has(b.name))
  const hidden = books.filter((b) => !b.published && !configured.has(b.name))
  const ordered = [...ranked, ...hidden]
  const book = ordered.find((b) => b.name === selected) ?? ordered[0]
  const index = ranked.indexOf(book)
  const missing = ranked.filter((b) => !b.cover)
  const currentCover = columnCovers.find((cover) => cover.src === book?.cover)
  const recommended =
    book &&
    recommendColumnCover(
      book.name,
      items.filter((i) => i.name !== book.name).map((i) => i.cover),
    )
  const sourceError = local.error || online.error
  const duplicate = books.some((b) => b.name === pending)
  const invalid = items.find((item) => urlIssue(item.cover))
  const busy = !!job || local.loading || online.loading

  useEffect(() => {
    props.setDirty(dirty || !!pending)
  }, [props.setDirty, dirty, pending])
  useEffect(() => {
    const row = list.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')
    const box = list.current
    if (row && box) {
      const top = row.offsetTop - box.scrollTop
      if (top < 0) box.scrollTop += top
      else if (top + row.offsetHeight > box.clientHeight)
        box.scrollTop += top + row.offsetHeight - box.clientHeight
    }
  }, [book?.name, index])

  function change(next: Column[], active: string) {
    if (next.length > 60) {
      setWarning('最多配置 60 个专栏。请先移除不再需要的专栏设置。')
      return
    }
    setWarning('')
    setSelected(active)
    state.edit({ items: next })
  }
  function patch(fields: Partial<Column>) {
    const updated = { ...columnData(book), ...fields }
    change(
      configured.has(book.name)
        ? items.map((item) => (item.name === book.name ? updated : item))
        : [...items, updated],
      book.name,
    )
  }
  function add() {
    if (!pending || duplicate || busy || items.length >= 60) return
    const { src, theme } = recommendColumnCover(
      pending,
      items.map((item) => item.cover),
    )
    change([...items, { ...defaultColumn(pending), cover: src, theme }], pending)
    setName('')
  }
  function fillCovers() {
    if (!missing.length || busy) return
    const next = new Map(items.map((item) => [item.name, item]))
    const used = new Set(items.map((item) => item.cover.split(/[?#]/, 1)[0]))
    const reserved = new Map<string, ColumnCoverPreset>()
    // 先为有明确主题的专栏留图，避免排在前面的无主题专栏占用。
    for (const item of missing) {
      const match = matchColumnCover(item.name)
      if (match && !used.has(match.src)) {
        used.add(match.src)
        reserved.set(item.name, match)
      }
    }
    for (const item of missing) {
      const { src, theme } = reserved.get(item.name) ?? fallbackColumnCover(item.name, used)
      used.add(src)
      next.set(item.name, { ...columnData(item), cover: src, theme })
    }
    change([...next.values()], book.name)
  }
  function chooseCover(cover: ColumnCoverPreset) {
    const theme = syncTheme ? cover.theme : book.theme
    if (book.cover !== cover.src || book.theme !== theme) patch({ cover: cover.src, theme })
  }
  async function load() {
    if (pending && !dirty && !confirm('放弃未添加的专栏名并读取最新版？')) return
    if (await state.load()) {
      setWarning('')
      setName('')
    }
  }
  return (
    <form className="settings-desk column-desk" onSubmit={(e) => e.preventDefault()}>
      <div className="settings-top panel">
        <div>
          <h2>专栏书架</h2>
          <p>
            {dirty || pending
              ? '有未保存的更改'
              : state.version
                ? '线上版本 · ' + siteDateTime(state.version)
                : '按文章自动归集'}
          </p>
        </div>
        <div className="settings-actions">
          <a href="/blog/" target="_blank" rel="noopener" className="more">
            查看博客
            <ArrowUpRight size={15} />
          </a>
          <button
            type="button"
            className="btn primary cut"
            disabled={busy || conflict || !!invalid || !dirty || !!pending || !!sourceError}
            onClick={() => void state.save()}
          >
            <Save size={16} />
            {job === 'save' ? '正在保存…' : '保存书架'}
          </button>
        </div>
      </div>
      {(conflict || error || warning || invalid || message || busy || sourceError) && (
        <div
          className="settings-message"
          role={conflict || error || warning || invalid || sourceError ? 'alert' : 'status'}
        >
          {conflict
            ? '其他窗口已更新专栏书架。本机输入已保留，请先复制改动再读取最新版。'
            : error ||
              warning ||
              (invalid && '请检查「' + invalid.name + '」的封面地址。') ||
              (sourceError && '文章清单不完整，请重试同步。') ||
              (busy ? (job === 'upload' ? '正在上传封面…' : '正在同步…') : message)}
          {(conflict || (error && !value)) && (
            <button type="button" className="more" disabled={busy} onClick={load}>
              <RefreshCw size={15} />
              读取最新版
            </button>
          )}
          {sourceError && (
            <button
              type="button"
              className="more"
              disabled={busy}
              onClick={() => {
                void local.reload()
                void online.reload()
              }}
            >
              重新同步
            </button>
          )}
        </div>
      )}
      {value && (
        <fieldset className="column-edit" disabled={busy || !!sourceError}>
          <section className="panel settings-card">
            <div className="desk-split">
              <h3>全部专栏 · {books.length}</h3>
              <small>已配置 {items.length} / 60</small>
            </div>
            <div className="column-add">
              <Field
                name="column_name"
                label="新增预备专栏"
                placeholder="输入名称"
                max={32}
                value={name}
                onChange={setName}
                issue={duplicate ? '同名专栏已存在' : ''}
              />
              <button
                type="button"
                className="btn outline"
                disabled={!pending || duplicate || items.length >= 60}
                onClick={add}
              >
                <Plus size={15} />
                添加
              </button>
            </div>
            <small>
              配置名称和封面将公开。预备专栏有公开文章后自动上架。{pending && '请先添加或清空输入再保存。'}
            </small>
            <div className="column-fill">
              <button type="button" className="more" disabled={!missing.length} onClick={fillCovers}>
                为未配图专栏分配封面
              </button>
              <small>{missing.length} 栏待配图 · 已选封面保持不变</small>
            </div>
            <div ref={list} className="column-list" role="group" aria-label="选择专栏">
              {ordered.map((item, i) => (
                <button
                  key={item.name}
                  type="button"
                  onClick={() => {
                    setSelected(item.name)
                    setWarning('')
                  }}
                  aria-pressed={book?.name === item.name}
                >
                  <span>{item.pinned ? <Pin size={14} /> : String(i + 1).padStart(2, '0')}</span>
                  <strong>{item.name}</strong>
                  <small>
                    {!item.count ? '预备' : !item.published ? '未发布' : item.published + ' 篇公开'}
                  </small>
                </button>
              ))}
            </div>
          </section>
          {book ? (
            <section className="panel settings-card">
              <div className="desk-split">
                <h3>{book.name}</h3>
                {index >= 0 && (
                  <div className="desk-row-tools">
                    <button
                      type="button"
                      aria-label="上移专栏"
                      title="上移"
                      disabled={ranked[index - 1]?.pinned !== book.pinned}
                      onClick={() => change(moveColumn(items, ranked, index, -1), book.name)}
                    >
                      <ArrowUp size={16} />
                    </button>
                    <button
                      type="button"
                      aria-label="下移专栏"
                      title="下移"
                      disabled={ranked[index + 1]?.pinned !== book.pinned}
                      onClick={() => change(moveColumn(items, ranked, index, 1), book.name)}
                    >
                      <ArrowDown size={16} />
                    </button>
                  </div>
                )}
              </div>
              {index < 0 ? (
                <>
                  <p>此专栏仅含草稿或私密文章。默认不会保存到公开配置，文章内容仍按各自状态控制。</p>
                  <button className="btn outline" type="button" onClick={() => patch({})}>
                    为此名称创建公开配置
                  </button>
                </>
              ) : (
                <>
                  <div className="column-sample">
                    <div className="volume" data-ink={book.theme}>
                      <VolumeLabel book={{ ...book, count: book.published }} number={index + 1} />
                    </div>
                    <div>
                      <button
                        type="button"
                        className="more"
                        aria-pressed={book.pinned}
                        onClick={() => patch({ pinned: !book.pinned })}
                      >
                        <Pin size={16} />
                        {book.pinned ? '取消置顶' : '置顶专栏'}
                      </button>
                      <small>置顶优先，同组可上下移动。</small>
                    </div>
                  </div>
                  <div className="desk-fields">
                    <Field
                      label="专栏导语"
                      name="column_summary"
                      multiline
                      max={120}
                      value={book.summary}
                      onChange={(summary) => patch({ summary })}
                      placeholder="留空展示最近更新的文章标题"
                    />
                    <div className="desk-wide column-themes" role="group" aria-label="和纸色板">
                      {(Object.keys(themes) as Theme[]).map((theme) => (
                        <button
                          key={theme}
                          type="button"
                          data-ink={theme}
                          aria-pressed={book.theme === theme}
                          onClick={() => patch({ theme })}
                        >
                          <span>{book.theme === theme && <Check size={13} />}</span>
                          {themes[theme]}
                        </button>
                      ))}
                    </div>
                    <div className="desk-wide desk-split">
                      <div>
                        <button type="button" className="more" onClick={() => chooseCover(recommended)}>
                          按专栏名推荐封面
                        </button>
                        <small>
                          {recommended.label} · {recommended.scene}
                        </small>
                      </div>
                      <label className="desk-check">
                        <input
                          type="checkbox"
                          checked={syncTheme}
                          onChange={(e) => setSyncTheme(e.currentTarget.checked)}
                        />
                        同步书脊色
                      </label>
                    </div>
                    <details className="desk-wide column-library">
                      <summary>
                        <ChevronDown size={16} />
                        <strong>内置 Kumo 封面库</strong>
                        <small>{currentCover?.label ?? (book.cover ? '自定义' : '和纸插画')}</small>
                      </summary>
                      <div className="column-choices" role="group" aria-label="选择内置封面">
                        {columnCovers.map((cover) => (
                          <button
                            key={cover.id}
                            type="button"
                            data-cover-id={cover.id}
                            data-ink={cover.theme}
                            title={cover.scene + ' · ' + themes[cover.theme]}
                            aria-pressed={book.cover === cover.src}
                            onClick={() => chooseCover(cover)}
                          >
                            <img
                              src={cover.src}
                              width="800"
                              height="1000"
                              alt=""
                              loading="lazy"
                              decoding="async"
                            />
                            <span>{cover.label}</span>
                            {cover.src === recommended.src && <b>推荐</b>}
                            {book.cover === cover.src && <Check size={18} />}
                          </button>
                        ))}
                      </div>
                    </details>
                    <PictureField
                      label="专栏封面"
                      name="column_cover"
                      transfer={transfer}
                      value={book.cover}
                      onChange={(cover) => patch({ cover })}
                    />
                  </div>
                  <div className="desk-split">
                    <small>也可上传自定义图片或填写地址。支持 8 MiB 以内的图片，推荐 4∶5。</small>
                    {book.cover && (
                      <button className="more" type="button" onClick={() => patch({ cover: '' })}>
                        恢复默认和纸插画
                      </button>
                    )}
                  </div>
                  {configured.has(book.name) && (
                    <button
                      className="more"
                      type="button"
                      onClick={() => {
                        if (confirm('移除此专栏的自定义设置？文章和已上传的图片都会保留。'))
                          change(
                            items.filter((item) => item.name !== book.name),
                            book.name,
                          )
                      }}
                    >
                      {book.count ? '恢复自动设置' : '移除预备专栏'}
                    </button>
                  )}
                </>
              )}
            </section>
          ) : (
            <p>添加一个预备专栏，开始整理文章。</p>
          )}
        </fieldset>
      )}
    </form>
  )
}
