import { useEffect, useRef, useState } from 'react'
import { api, ApiError, errorText, type Article, type EditorEntry, type PublishedPost } from '../../lib/api'
import { slugifyTitle } from '../../lib/studioMarkdown'
import { validSlug } from '../../lib/articles'
import { notify } from '../../lib/feedback'
import { useRemote } from '../../lib/remote'
import {
  autosavePlan,
  blankArticle,
  editablePost,
  parseTags,
  readSnapshot,
  removeSnapshot,
  snapshotDiffers,
  writeSnapshot,
  type Snapshot,
} from '../../lib/studioSnapshots'

const jobs = {
  load: '载入中…',
  save: '正在保存…',
  autosave: '自动保存中…',
  upload: '正在上传图片…',
  import: '正在读取 Markdown…',
  delete: '删除中…',
}
type Job = keyof typeof jobs

const collection = '/api/studio/posts'
const endpoint = (slug: string) => collection + '/' + encodeURIComponent(slug)
export type ArticleModel = ReturnType<typeof useArticleDraft>
type SaveFields = { draft: Article; tags: string }
type Status = Article['status']
type Conflict = { server: PublishedPost; intent: Status; message: string }
type Stamp = { label: string; at?: number }
export type EditorProps = {
  token: string
  dirty: boolean
  setDirty: (dirty: boolean) => void
  active: boolean
}

export function clockTime(value: number | string) {
  return new Date(value).toLocaleTimeString('zh-CN', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}

function serverConflict(error: unknown) {
  if (!(error instanceof ApiError) || error.status !== 409) return
  const data = error.data as
    { code?: string; server_post?: PublishedPost; server_updated_at?: string } | undefined
  if (
    data?.code === 'VERSION_CONFLICT' &&
    data.server_post &&
    typeof data.server_updated_at === 'string' &&
    data.server_post.updated_at === data.server_updated_at
  )
    return data.server_post
}

// 已发布文章和新稿都没有后台自动写权限。发布状态取自实际载入的文章，不能依赖异步列表刷新。
export function useArticleDraft({
  token,
  dirty,
  setDirty,
  active,
  onImported,
}: EditorProps & { onImported: () => void }) {
  const { data, reload, error } = useRemote<EditorEntry[]>(collection, token)
  const entries = data ?? []
  const [draft, setDraft] = useState(blankArticle)
  const [tags, setTags] = useState('')
  const [record, setRecord] = useState<PublishedPost | null>(null)
  const original = record?.slug || ''
  const archived = entries.some((p) => p.slug === original && p.has_source)
  const published = record?.status === 'published'
  const [version, setVersion] = useState<string | null>(null)
  const [epoch, setEpoch] = useState(0)
  const [job, setJob] = useState<Job | null>(null)
  const busy = job ? jobs[job] : ''
  const [message, setMessage] = useState('')
  const [failed, setFailed] = useState(false)
  const [conflict, setConflict] = useState<Conflict | null>(null)
  const [comparing, setComparing] = useState(false)
  const [snapshot, setSnapshot] = useState(() => recover('', blankArticle, ''))
  const [stamp, setStamp] = useState<Stamp>({ label: '尚未保存' })
  const locked = useRef(false)
  const revision = useRef(0)
  const plan = autosavePlan(record, !!draft.title.trim() && validSlug(draft.slug))
  const localOnly = plan?.target === 'snapshot'
  const readOnly = job !== null && job !== 'autosave'

  function begin(job: Job) {
    if (locked.current) return false
    locked.current = true
    setJob(job)
    setMessage('')
    return true
  }
  function end() {
    locked.current = false
    setJob(null)
  }
  function recover(key: string, fields: Article, tagText: string) {
    const saved = readSnapshot(key)
    return saved && snapshotDiffers(saved, fields, tagText) ? saved : null
  }
  function update(changes: Partial<Article>, tagText?: string) {
    revision.current++
    setDraft((prev) => ({ ...prev, ...changes }))
    if (tagText !== undefined) setTags(tagText)
    setDirty(true)
    setFailed(false)
    setMessage('')
    setStamp((prev) => ({ ...prev, label: localOnly ? '本地快照待保存' : '等待自动保存' }))
  }
  function load(post: PublishedPost | null, imported?: Article) {
    const fields = imported || (post ? editablePost(post) : blankArticle)
    const text = fields.tags.join('，')
    setDraft(fields)
    setTags(text)
    setRecord(post)
    setVersion(post?.updated_at ?? null)
    setEpoch((prev) => prev + 1)
    setDirty(!!imported)
    setFailed(false)
    setConflict(null)
    setComparing(false)
    setMessage('')
    setSnapshot(imported ? null : recover(post?.slug || '', fields, text))
    setStamp(
      post
        ? { label: post.status === 'published' ? '已发布' : '已存草稿', at: Date.parse(post.updated_at) }
        : { label: imported ? '本地快照待保存' : '尚未保存' },
    )
  }
  function discard() {
    removeSnapshot(original)
    setSnapshot(null)
  }
  function restore(saved: Snapshot) {
    if (dirty && !confirm('用快照替换当前尚未保存的更改？')) return
    update({ ...saved.draft, status: record?.status ?? 'draft' }, saved.tags)
    // 快照基于旧版本时不能把新拉到的时间戳当作自己的版本。
    if (record && saved.baseUpdatedAt) setVersion(saved.baseUpdatedAt)
    setEpoch((prev) => prev + 1)
    setSnapshot(null)
    setStamp({ label: '已恢复本地快照', at: saved.savedAt })
  }
  function canLeave() {
    return !locked.current && (!dirty || confirm('当前文章有未提交的修改，确定离开并放弃这些更改？'))
  }
  function leave() {
    if (!canLeave()) return false
    load(null)
    return true
  }
  async function edit(slug: string) {
    if (!slug) return leave()
    if (!canLeave()) return false
    if (!begin('load')) return
    try {
      load(await api<PublishedPost>(endpoint(slug), { token }))
      return true
    } catch (e) {
      setMessage(errorText(e))
    } finally {
      end()
    }
  }

  async function save(
    status: Status,
    mode: 'manual' | 'auto' | 'overwrite' = 'manual',
    fields?: SaveFields,
  ) {
    if (locked.current) return
    if (conflict && mode !== 'overwrite') {
      setComparing(true)
      return
    }
    const auto = mode === 'auto'
    if (auto && (plan?.target !== 'server' || status !== 'draft' || snapshot)) return
    const input = fields?.draft ?? draft
    const nextTags = fields?.tags ?? tags
    const slug = input.slug.trim() || slugifyTitle(input.title)
    // 接口要求标题非空。临时标题仅用于草稿，正文和第一行标题始终独立。
    const title = input.title.trim() || (status === 'draft' ? '未命名草稿 · ' + slug : '')
    if (!title) {
      setMessage('发布前请先填写文章标题。')
      return
    }
    if (!validSlug(slug)) {
      setMessage('Slug 可含汉字、小写字母、数字、下划线和短横线，请用汉字或字母数字开头。')
      return
    }
    if (status === 'published' && !input.content_md.trim()) {
      setMessage('发布前请写一点正文。')
      return
    }
    if (status === 'draft' && archived) {
      setMessage('仍有静态归档，不能转为草稿。')
      return
    }
    if (
      status === 'draft' &&
      (published || conflict?.server.status === 'published') &&
      !confirm('转为草稿后，公开页面将不再展示这篇在线文章。继续吗？')
    )
      return
    if (snapshot && !confirm('保存当前内容后，将丢弃尚未恢复的本地快照。继续吗？')) return
    if (!begin(auto ? 'autosave' : 'save')) return
    const sent = revision.current
    const expected = mode === 'overwrite' ? conflict?.server.updated_at : version
    const body = {
      ...input,
      title,
      slug,
      status,
      category: input.category.trim() || '随笔',
      tags: parseTags(nextTags),
      ...(original && { expected_updated_at: expected }),
    }
    try {
      const saved = await api<PublishedPost>(original ? endpoint(original) : collection, {
        token,
        body,
        method: original ? 'PUT' : 'POST',
      })
      setRecord(saved)
      setVersion(saved.updated_at)
      setConflict(null)
      setComparing(false)
      setFailed(false)
      discard()
      if (original !== saved.slug) removeSnapshot(saved.slug)
      // 后台保存时允许继续输入。回包只确认发出时的修订，绝不替换后来的文本或重建撤销栈。
      const newer = sent !== revision.current
      if (!newer) {
        setDirty(false)
        setDraft(editablePost(saved))
        setTags(saved.tags.join('，'))
      }
      const label = auto
        ? '已自动保存'
        : status === 'published'
          ? published
            ? '文章已更新'
            : '文章已发布'
          : '草稿已保存'
      setStamp({ label: newer ? '等待自动保存' : label, at: Date.parse(saved.updated_at) })
      if (!auto) notify(label, 'note', saved.title)
      void reload()
      return true
    } catch (e) {
      const server = serverConflict(e)
      if (server) {
        // 弹窗的改动只在明确提交后进入冲突版本，保证覆盖重试带上本次填写的信息。
        if (fields) update({ ...input, title, slug }, nextTags)
        setConflict({ server, intent: status, message: errorText(e) })
        setComparing(true)
      } else {
        setMessage(errorText(e))
        // 手动提交失败时，仍为新稿和已发布文章保留本地恢复途径。
        setFailed(!localOnly && sent === revision.current)
      }
    } finally {
      end()
    }
  }
  function pull() {
    if (!conflict || locked.current) return
    discard()
    load(conflict.server)
    void reload()
    notify('已拉取服务端版本', 'note')
  }
  useEffect(() => {
    if (!dirty || busy || failed || conflict || snapshot || !plan || (!localOnly && !active)) return
    const timer = window.setTimeout(() => {
      if (locked.current) return
      if (!localOnly) {
        void save('draft', 'auto')
        return
      }
      const savedAt = Date.now()
      if (writeSnapshot(original, { version: 1, savedAt, baseUpdatedAt: version, draft, tags })) {
        setStamp({ label: '已存本地快照', at: savedAt })
      } else {
        setMessage('浏览器存储不可用或已满，请手动保存文章。')
        setFailed(true)
      }
    }, plan.delay)
    return () => clearTimeout(timer)
  }, [
    draft,
    tags,
    version,
    original,
    localOnly,
    plan,
    dirty,
    failed,
    busy,
    conflict,
    snapshot,
    token,
    active,
  ])

  async function remove(p: EditorEntry) {
    const note = p.has_source ? '静态归档及其评论将保留。' : '文章评论也会一起删除，无法恢复。'
    if (
      locked.current ||
      !confirm(
        '确认删除《' +
          p.title +
          '》的在线版本？' +
          (dirty && original === p.slug ? '当前未保存的修改也会丢失。' : '') +
          note,
      ) ||
      !begin('delete')
    )
      return
    try {
      await api(endpoint(p.slug), { token, method: 'DELETE' })
      removeSnapshot(p.slug)
      if (original === p.slug) load(null)
      notify('在线版本已删除', 'note')
      void reload()
    } catch (e) {
      setMessage(errorText(e))
    } finally {
      end()
    }
  }

  async function loadMarkdown(files: File[]) {
    if (locked.current || !files.length) return
    if (files.length !== 1 || !/.+\.md$/i.test(files[0].name)) {
      setMessage('请一次选择一个 .md 文件。')
      return
    }
    if (
      (dirty || readSnapshot('')) &&
      !confirm('导入文件会替换当前编辑内容及新建文章的本地快照，确认继续？')
    )
      return
    if (!begin('import')) return
    try {
      const { importMarkdown } = await import('../../lib/importMarkdown')
      const imported = await importMarkdown(files[0])
      load(null, imported)
      onImported()
      if (entries.some((p) => p.slug === imported.slug))
        setMessage('此 Slug 已存在，请修改后保存。原文章保持不变。')
      notify('已导入本地 Markdown', 'note', '已填入新草稿，确认内容后再保存。')
    } catch (e) {
      setMessage(e instanceof Error ? e.message : '读取文件失败，请检查 Markdown 内容。')
    } finally {
      end()
    }
  }
  const status =
    busy ||
    (conflict
      ? '版本冲突 · 自动保存已暂停'
      : snapshot
        ? '等待确认本地快照'
        : failed
          ? '保存失败'
          : dirty && !plan
            ? '请保存草稿以补全文章信息'
            : stamp.label)
  return {
    entries,
    loading: !data && !error,
    leave,
    reload,
    error,
    draft,
    tags,
    original,
    published,
    archived,
    version,
    epoch,
    busy,
    readOnly,
    message,
    setMessage,
    begin,
    end,
    update,
    edit,
    remove,
    save,
    loadMarkdown,
    status,
    savedAt: stamp.at,
    conflict,
    comparing,
    setComparing,
    pull,
    snapshot,
    restore,
    discard,
  }
}
