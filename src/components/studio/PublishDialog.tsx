import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ImagePlus, Lock, Save, Send, WandSparkles } from 'lucide-react'
import { mergeWorks, workTitle, type WorksData } from '../../lib/showcase'
import { useRemote } from '../../lib/remote'
import { errorText, upload, uploadSummary, type Article, type Preset } from '../../lib/api'
import { readUrl, validArticleUrl, validSlug } from '../../lib/articles'
import { imageReferrerPolicy } from '../../lib/mediaPolicy'
import { extractSummary, slugifyTitle } from '../../lib/studioMarkdown'
import { articleColumns } from '../../lib/studioSnapshots'
import type { Shelf } from '../../lib/columns'
import Dialog from '../layout/Dialog'
import { mergeTerms, publicationTerms, termIssue, type Selection, type TermKind } from './publicationTerms'
import { PublishComplete, VisibilityChange } from './PublishOutcome'
import TermPicker from './TermPicker'
import StylePicker from './StylePicker'
import type { ArticleModel } from './useArticleDraft'
import { useSessionGuard } from './useFormRevision'

export type PublishStep = 'settings' | 'draft' | 'saved' | 'updated'
type StaticPost = { slug: string; columns?: string[]; category?: string; tags?: string[] }
type Props = {
  step: PublishStep
  complete: (updated: boolean) => void
  library: () => void
  model: ArticleModel
  token: string
  close: () => void
  previewStyle: (key: Preset) => void
  suspended: boolean
  setDialogDirty: (dirty: boolean) => void
}

function changed(current: Selection, initial: Selection) {
  return (
    !!current.input ||
    current.values.length !== initial.values.length ||
    current.values.some((value, index) => value !== initial.values[index])
  )
}

export default function PublishDialog({
  model,
  token,
  step,
  complete,
  library,
  close,
  previewStyle,
  suspended,
  setDialogDirty,
}: Props) {
  const { published, archived, busy, save, begin, end, message, setMessage } = model
  const done = step === 'saved' || step === 'updated'
  const [confirming, setConfirming] = useState<'draft' | 'private' | null>(step === 'draft' ? 'draft' : null)
  const [picker, setPicker] = useState<TermKind | null>(null)
  const trigger = useRef<HTMLElement | null>(null)
  useLayoutEffect(() => {
    if (!confirming && !done) trigger.current?.focus({ preventScroll: true })
  }, [confirming, done])
  const shelf = useRemote<Shelf>(done ? '' : '/api/columns')
  const archive = useRemote<StaticPost[]>(done ? '' : '/static-posts.json')
  // 复用文章库的鉴权摘要，开窗时刷新一次，包含其他标签页刚保存的草稿与私密稿。
  const { entries, reload } = model
  useEffect(() => {
    if (!done && !suspended) void reload?.()
  }, [reload, done, suspended])
  const terms = useMemo(
    () =>
      publicationTerms(
        entries ?? [],
        Array.isArray(archive.data) ? archive.data : [],
        shelf.data?.items ?? [],
      ),
    [entries, archive.data, shelf.data],
  )
  // 预填与取消都不写入编辑器和自动保存队列。只有确认时才将这一版设置提交给保存逻辑。
  const [fields, setFields] = useState<Article>(() => ({
    ...model.draft,
    slug: model.draft.slug.trim() || slugifyTitle(model.draft.title),
  }))
  const [tags, setTags] = useState<Selection>(() => ({
    values: mergeTerms('tags', [], model.tags, []),
    input: '',
  }))
  const [columns, setColumns] = useState<Selection>(() => ({
    values: articleColumns(fields.columns, fields.category).filter((item) => item !== '未分类'),
    input: '',
  }))
  const [coverStatus, setCoverStatus] = useState('')
  const uploadingCover = useRef(false)
  const session = useSessionGuard(token, () => {
    if (uploadingCover.current) {
      uploadingCover.current = false
      end()
    }
  })
  // 以预填后的初值为准，只比较设置字段，不序列化长文正文。
  const initial = useRef({ fields, tags, columns }).current
  const dialogDirty =
    !done &&
    (changed(columns, initial.columns) ||
      changed(tags, initial.tags) ||
      (Object.keys(fields) as (keyof Article)[]).some((key) =>
        key === 'related_projects'
          ? fields[key].length !== initial.fields[key].length ||
            fields[key].some((slug, index) => slug !== initial.fields[key][index])
          : fields[key] !== initial.fields[key],
      ))
  useLayoutEffect(() => setDialogDirty(dialogDirty), [dialogDirty, setDialogDirty])
  useLayoutEffect(() => () => setDialogDirty(false), [setDialogDirty])
  function termPicker(name: TermKind) {
    return (
      <TermPicker
        name={name}
        options={terms[name]}
        selection={name === 'columns' ? columns : tags}
        open={picker === name}
        setOpen={(open) => setPicker((current) => (open ? name : current === name ? null : current))}
        onChange={(next) => {
          if (name === 'columns') setColumns(next)
          else setTags(next)
          setMessage('')
        }}
      />
    )
  }
  const patch = (changes: Partial<Article>) => {
    setFields((prev) => ({ ...prev, ...changes }))
    setMessage('')
  }
  const slug = fields.slug.trim()
  const cover = fields.cover?.trim()
  const safeCover = !cover || validArticleUrl(cover)
  const projects = mergeWorks(useRemote<WorksData>(done ? '' : '/api/works').data)
  const customProjects = fields.related_projects.filter((slug) => !projects.some((p) => p.slug === slug))
  async function addCover(file: File) {
    if (!begin('upload')) return
    const current = session()
    uploadingCover.current = true
    setCoverStatus('')
    try {
      const image = await upload(file, token)
      if (!current()) return
      patch({ cover: image.url })
      setCoverStatus('封面已上传 · ' + uploadSummary([image]))
    } catch (error) {
      if (current()) setMessage(errorText(error))
    } finally {
      if (current()) {
        uploadingCover.current = false
        end()
      }
    }
  }
  async function submit(status: Article['status'], confirmed = false) {
    if (busy) return
    const selected = mergeTerms('columns', columns.values, columns.input, terms.columns)
    const badges = mergeTerms('tags', tags.values, tags.input, terms.tags)
    const issue = termIssue('columns', selected) || termIssue('tags', badges)
    if (issue) {
      setMessage(issue)
      return
    }
    // 允许直接保存完整的手输入词，但不要把仅用于查找的半截关键词误建成新词。
    for (const name of ['columns', 'tags'] as const) {
      const query = (name === 'columns' ? columns : tags).input.trim().toLowerCase()
      if (
        query &&
        terms[name].some((t) => t.name.toLowerCase().includes(query)) &&
        !terms[name].some((t) => t.name.toLowerCase() === query)
      ) {
        setMessage('请先勾选匹配项、新建或清空搜索词，再保存。')
        return
      }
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
    if (
      fields.series_order !== null &&
      (!Number.isInteger(fields.series_order) || fields.series_order < 1 || fields.series_order > 100000)
    ) {
      setMessage('篇序请填写 1 到 100000 之间的整数。')
      return
    }
    if (published && status !== 'published' && !model.conflict && !confirmed) {
      trigger.current = document.activeElement as HTMLElement
      setPicker(null)
      setConfirming(status)
      return
    }
    const current = session()
    const saved = await save(
      status,
      'manual',
      {
        draft: {
          ...fields,
          columns: selected,
          category: selected[0] || '未分类',
          cover: cover || null,
          original_url: fields.original_url?.trim() || null,
          migrated_from: fields.migrated_from?.trim() || null,
        },
        tags: badges.join('，'),
      },
      confirmed,
    )
    if (current() && saved) complete(published && status === 'published')
  }
  function cancel() {
    if (picker) return setPicker(null)
    if (confirming) return setConfirming(null)
    setMessage('')
    close()
  }
  return (
    <Dialog
      title={done ? '保存结果' : confirming ? '切换可见范围' : '发布设置'}
      variant="publish-dialog"
      suspended={suspended}
      locked={!!busy}
      close={cancel}
    >
      {done && (
        <PublishComplete post={model.draft} updated={step === 'updated'} library={library} edit={close} />
      )}
      {!done && confirming && (
        <VisibilityChange
          status={confirming}
          busy={!!busy}
          cancel={cancel}
          confirm={() => {
            const current = session()
            void submit(confirming, true).finally(() => {
              if (current()) setConfirming(null)
            })
          }}
        />
      )}
      {!done && (
        <form className="publish-form" hidden={!!confirming} onSubmit={(e) => e.preventDefault()}>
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
                {termPicker('columns')}
                {termPicker('tags')}
              </div>
              {(shelf.error || archive.error || model.error) && (
                <small className="url-preview">部分候选词暂时无法载入，仍可手动输入。</small>
              )}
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
                {cover && safeCover && (
                  <img src={cover} referrerPolicy={imageReferrerPolicy(cover)} alt="封面预览" />
                )}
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
                      onChange={(e) =>
                        patch({ series_order: e.target.value ? Number(e.target.value) : null })
                      }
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
                  <p className="url-preview">
                    来源标识 · {[fields.source_platform, fields.source_id].filter(Boolean).join(' / ')}
                  </p>
                )}
              </details>
            </fieldset>
          </div>
          <div className="publish-actions">
            {message ? (
              <p role="alert">{message}</p>
            ) : busy ? (
              <p role="status">{busy}</p>
            ) : archived ? (
              <p>静态归档不能转为草稿或仅自己可见。</p>
            ) : (
              published && <p>设为仅自己可见后，文章将立即从公开列表、搜索与订阅中隐藏。</p>
            )}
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
      )}
    </Dialog>
  )
}
