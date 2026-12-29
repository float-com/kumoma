import { useLayoutEffect, useRef, useState } from 'react'
import { ImagePlus, Lock, Save, Send, WandSparkles } from 'lucide-react'
import { mergeWorks, workTitle, type WorksData } from '../../lib/showcase'
import { useRemote } from '../../lib/remote'
import { errorText, upload, uploadSummary, type Article, type Preset } from '../../lib/api'
import { readUrl, validArticleUrl, validSlug } from '../../lib/articles'
import { imageReferrerPolicy } from '../../lib/mediaPolicy'
import { extractSummary, slugifyTitle } from '../../lib/studioMarkdown'
import { articleColumns, columnsError, parseTags } from '../../lib/studioSnapshots'
import Dialog from '../layout/Dialog'
import StylePicker from './StylePicker'
import type { ArticleModel } from './useArticleDraft'

const categories = ['技术笔记', '独立游戏', '算法竞赛', '全栈开发', '随笔']
type Props = {
  model: ArticleModel
  token: string
  close: () => void
  previewStyle: (key: Preset) => void
  suspended: boolean
  setDialogDirty: (dirty: boolean) => void
}

export default function PublishDialog({ model, token, close, previewStyle, suspended, setDialogDirty }: Props) {
  const { published, archived, busy, save, begin, end, message, setMessage } = model
  // 预填与取消都不写入编辑器和自动保存队列。只有确认时才将这一版设置提交给保存逻辑。
  const [fields, setFields] = useState<Article>(() => ({
    ...model.draft,
    slug: model.draft.slug.trim() || slugifyTitle(model.draft.title),
  }))
  const [tags, setTags] = useState(model.tags)
  const [columnText, setColumnText] = useState(() => articleColumns(fields.columns, fields.category).join('，'))
  const [coverStatus, setCoverStatus] = useState('')
  // 以预填后的初值为准，只比较设置字段，不序列化长文正文。
  const initial = useRef({ fields, tags, columnText }).current
  const dialogDirty =
    columnText !== initial.columnText ||
    tags !== initial.tags ||
    (Object.keys(fields) as (keyof Article)[]).some((key) =>
      key === 'related_projects'
        ? fields[key].length !== initial.fields[key].length ||
          fields[key].some((slug, index) => slug !== initial.fields[key][index])
        : fields[key] !== initial.fields[key],
    )
  useLayoutEffect(() => setDialogDirty(dialogDirty), [dialogDirty, setDialogDirty])
  useLayoutEffect(() => () => setDialogDirty(false), [setDialogDirty])
  const badges = parseTags(tags)
  const columns = columnText === initial.columnText
    ? articleColumns(fields.columns, fields.category)
    : parseTags(columnText)
  function changeColumns(value: string) {
    setColumnText(value)
    setMessage('')
  }
  const patch = (changes: Partial<Article>) => {
    setFields((prev) => ({ ...prev, ...changes }))
    setMessage('')
  }
  const slug = fields.slug.trim()
  const cover = fields.cover?.trim()
  const safeCover = !cover || validArticleUrl(cover)
  const projects = mergeWorks(useRemote<WorksData>('/api/works').data)
  const customProjects = fields.related_projects.filter((slug) => !projects.some((p) => p.slug === slug))
  async function addCover(file: File) {
    if (!begin('upload')) return
    setCoverStatus('')
    try {
      const image = await upload(file, token)
      patch({ cover: image.url })
      setCoverStatus('封面已上传 · ' + uploadSummary([image]))
    } catch (error) {
      setMessage(errorText(error))
    } finally {
      end()
    }
  }
  async function submit(status: Article['status']) {
    if (busy) return
    const issue = columnsError(columns)
    if (issue) {
      setMessage(issue)
      return
    }
    if (slug && !validSlug(slug)) {
      setMessage('请检查 Slug，只可使用汉字、小写字母、数字、短横线和下划线，首字不能是符号。')
      return
    }
    if (!safeCover) {
      setMessage('请填写站内绝对路径或有效的 HTTP(S) 封面地址。')
      return
    }
    if (fields.original_url && !validArticleUrl(fields.original_url)) {
      setMessage('请在进阶信息中修正或清除 original_url 原文链接（最多 2048 字）。')
      return
    }
    if ([fields.series, fields.migrated_from].some((value) => value && Array.from(value).length > 80)) {
      setMessage('请检查进阶信息，系列与迁移来源各不超过 80 个字符。')
      return
    }
    if (fields.related_projects.length > 40 || fields.related_projects.some((item) => !validSlug(item))) {
      setMessage('请检查进阶信息，每个关联作品都要有合法 Slug，最多 40 项。')
      return
    }
    if (badges.length > 18 || badges.some((tag) => Array.from(tag).length > 32)) {
      setMessage('最多填写 18 个标签，每个标签不超过 32 字。')
      return
    }
    if (
      fields.series_order !== null &&
      (!Number.isInteger(fields.series_order) || fields.series_order < 1 || fields.series_order > 100000)
    ) {
      setMessage('篇序请填写 1 到 100000 之间的整数。')
      return
    }
    if (
      await save(status, 'manual', {
        draft: {
          ...fields,
          columns,
          category: columns[0] || '未分类',
          cover: cover || null,
          original_url: fields.original_url?.trim() || null,
          migrated_from: fields.migrated_from?.trim() || null,
        },
        tags,
      })
    )
      close()
  }
  function cancel() {
    setMessage('')
    close()
  }
  return (
    <Dialog title="发布设置" variant="publish-dialog" suspended={suspended} locked={!!busy} close={cancel}>
      <form className="publish-form" onSubmit={(e) => e.preventDefault()}>
        <div className="publish-scroll">
          <fieldset className="publish-fields" disabled={!!busy}>
            <label>
              Slug（文章网址路径）
              <input
                data-initial
                name="slug"
                autoComplete="off"
                spellCheck={false}
                maxLength={192}
                value={fields.slug}
                readOnly={archived}
                onChange={(e) => patch({ slug: e.target.value.toLowerCase() })}
              />
              <small className="url-preview">
                {!slug
                  ? '留空时按文章标题自动生成网址'
                  : validSlug(slug)
                    ? decodeURI(readUrl(slug))
                    : '请输入合法 Slug（最多 96 个字符）'}
                {archived && ' · 静态归档不可改名'}
              </small>
            </label>
            <div className="publish-taxonomy">
              <div>
                <label>
                  专栏（最多 8 个）
                  <input
                    name="columns"
                    value={columnText}
                    placeholder="用逗号或顿号分隔，留空为未分类"
                    onChange={(e) => changeColumns(e.target.value)}
                  />
                  <small className="url-preview">首个为主分类 · {columns[0] || '未分类'}</small>
                </label>
                <div className="meta-chips">
                  {categories.map((category) => (
                    <button
                      type="button"
                      key={category}
                      aria-pressed={columns.includes(category)}
                      disabled={!columns.includes(category) && columns.length >= 8}
                      onClick={() => changeColumns(
                        (columns.includes(category)
                          ? columns.filter((item) => item !== category)
                          : [...columns, category]).join('，'),
                      )}
                    >
                      {category}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label>
                  标签
                  <input
                    name="tags"
                    value={tags}
                    placeholder="用逗号或顿号分隔"
                    onChange={(e) => {
                      setTags(e.target.value)
                      setMessage('')
                    }}
                  />
                </label>
                <div className="meta-chips">
                  {badges.map((tag) => (
                    <span key={tag}>{tag}</span>
                  ))}
                </div>
              </div>
            </div>
            <div>
              <div className="publish-line">
                <label htmlFor="publish-summary">摘要</label>
                <button
                  type="button"
                  className="more"
                  onClick={() => {
                    const summary = extractSummary(fields.content_md)
                    if (summary) patch({ summary })
                    else setMessage('没有找到可提取的正文段落，原摘要已保留。')
                  }}
                >
                  <WandSparkles size={14} />
                  自动提取首段
                </button>
              </div>
              <textarea
                name="summary"
                id="publish-summary"
                rows={3}
                maxLength={500}
                placeholder="用几句话介绍这篇文章"
                value={fields.summary}
                onChange={(e) => patch({ summary: e.target.value })}
              />
            </div>
            <div className="cover-row">
              <label>
                封面图
                <input
                  name="cover"
                  maxLength={2048}
                  value={fields.cover ?? ''}
                  placeholder="/uploads/… 或 https://"
                  onChange={(e) => {
                    setCoverStatus('')
                    patch({ cover: e.target.value || null })
                  }}
                />
              </label>
              <label className="file-label">
                <ImagePlus size={16} />
                上传封面
                <input
                  aria-label="上传封面"
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    if (file) void addCover(file)
                    e.target.value = ''
                  }}
                />
              </label>
              {cover && safeCover && <img src={cover} referrerPolicy={imageReferrerPolicy(cover)} alt="封面预览" />}
            </div>
            {coverStatus && (
              <small role="status" className="cover-status">
                {coverStatus}
              </small>
            )}
            <div>
              <h3>文章背景风格</h3>
              <StylePicker
                compact
                value={fields.style_preset}
                onChange={(key) => {
                  patch({ style_preset: key })
                  previewStyle(key)
                }}
              />
            </div>
            <details className="extra-fields">
              <summary>进阶信息 · 连载系列与关联作品</summary>
              <div>
                <label>
                  连载系列
                  <input
                    value={fields.series ?? ''}
                    name="series"
                    maxLength={80}
                    onChange={(e) => patch({ series: e.target.value || null })}
                  />
                </label>
                <label>
                  篇序
                  <input
                    type="number"
                    min={1}
                    max={100000}
                    value={fields.series_order ?? ''}
                    name="seriesOrder"
                    onChange={(e) => patch({ series_order: e.target.value ? Number(e.target.value) : null })}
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
                      checked={fields.related_projects.includes(p.slug)}
                      onChange={(e) =>
                        patch({
                          related_projects: e.target.checked
                            ? [...fields.related_projects, p.slug]
                            : fields.related_projects.filter((s) => s !== p.slug),
                        })
                      }
                    />
                    {workTitle(p)}
                  </label>
                ))}
                {customProjects.map((slug) => (
                  <label key={slug}>
                    <input
                      type="checkbox"
                      checked
                      onChange={() =>
                        patch({ related_projects: fields.related_projects.filter((item) => item !== slug) })
                      }
                    />
                    {slug}（自定义）
                  </label>
                ))}
              </fieldset>
              {(fields.migrated_from !== null || fields.original_url !== null) && (
                <div>
                  <label>
                    迁移来源
                    <input
                      name="migratedFrom"
                      value={fields.migrated_from ?? ''}
                      onChange={(e) => patch({ migrated_from: e.target.value })}
                    />
                  </label>
                  <label>
                    原文链接
                    <input
                      name="originalUrl"
                      value={fields.original_url ?? ''}
                      onChange={(e) => patch({ original_url: e.target.value })}
                    />
                  </label>
                </div>
              )}
              {(fields.source_platform || fields.source_id) && (
                <p className="url-preview">来源标识 · {[fields.source_platform, fields.source_id].filter(Boolean).join(' / ')}</p>
              )}
            </details>
          </fieldset>
        </div>
        <div className="publish-actions">
          {message ? <p role="alert">{message}</p> : busy ? <p role="status">{busy}</p> :
            archived ? <p>静态归档不能转为草稿或仅自己可见。</p> :
            published && <p>设为仅自己可见后，文章将立即从公开列表、搜索与订阅中隐藏。</p>}
          <button type="button" className="more" disabled={!!busy} onClick={cancel}>
            取消
          </button>
          <button
            type="button"
            className="btn outline"
            title={archived ? '静态归档不能设为仅自己可见' : undefined}
            disabled={!!busy || archived}
            onClick={() => void submit('private')}
          >
            <Lock size={15} />
            设为仅自己可见
          </button>
          <button
            type="button"
            className="btn outline"
            title={archived ? '静态归档不能转为草稿' : undefined}
            disabled={!!busy || archived}
            onClick={() => void submit('draft')}
          >
            <Save size={15} />
            {published || fields.status === 'private' ? '转为草稿' : '保存草稿'}
          </button>
          <button
            type="button"
            className="btn primary cut"
            disabled={!!busy}
            onClick={() => void submit('published')}
          >
            <Send size={15} />
            {published ? '确认更新' : '确认发布'}
          </button>
        </div>
      </form>
    </Dialog>
  )
}
