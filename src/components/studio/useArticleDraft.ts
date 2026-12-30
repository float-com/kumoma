import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { api, ApiError, errorText, type Article, type EditorEntry, type PublishedPost } from '../../lib/api'
import { slugifyTitle } from '../../lib/studioMarkdown'
import { validSlug } from '../../lib/articles'
import { notify } from '../../lib/feedback'
import { useRemote } from '../../lib/remote'
import { siteInstant } from '../../lib/siteDate'
import {
  articleColumns,
  autosavePlan,
  blankArticle,
  columnsError,
  editablePost,
  parseTags,
  newDraftId,
  statusLabels,
  type Recovery,
} from '../../lib/studioSnapshots'
import { useDraftRecovery } from './useDraftRecovery'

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
  navigating: boolean
}

export function clockTime(value: number | string) {
  return new Date(value).toLocaleTimeString('zh-CN', {
    timeZone: 'Asia/Shanghai',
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

// 只有服务端的草稿允许自动写入。实际载入的文章决定保存策略，不能依赖异步列表刷新。
export function useArticleDraft({
  token,
  dirty,
  setDirty,
  active,
  navigating,
  settingsOpen = false,
  onImported,
}: EditorProps & { settingsOpen?: boolean; onImported: () => void }) {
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
  const [headerError, setHeaderError] = useState<{ file: File; message: string } | null>(null)
  const [failed, setFailed] = useState<'auth' | 'server' | 'local' | 'invalid' | null>(null)
  const [missing, setMissing] = useState(false)
  const paused = useRef(false)
  const [localError, setLocalError] = useState(false)
  const [conflict, setConflict] = useState<Conflict | null>(null)
  const [comparing, setComparing] = useState(false)
  const recovery = useDraftRecovery(data, dirty, persist)
  const { snapshot, discard } = recovery
  const [stamp, setStamp] = useState<Stamp>({ label: '尚未保存' })
  const locked = useRef<Job | null>(null)
  const revision = useRef(0)
  const sessionRef = useRef(0)
  const tokenRef = useRef(token)
  useLayoutEffect(() => {
    tokenRef.current = token
  }, [token])
  const latest = useRef({ draft, tags })
  const titleLength = Array.from(draft.title.trim()).length
  const plan = autosavePlan(record, titleLength > 0 && titleLength <= 150 && validSlug(draft.slug))
  const localOnly = plan.target === 'snapshot' || missing || !!conflict || failed === 'server' || failed === 'auth'
  const readOnly = job !== null && job !== 'autosave'

  useLayoutEffect(() => {
    const invalidate = () => {
      sessionRef.current++
    }
    document.addEventListener('kumoma:discard-draft', invalidate)
    return () => {
      document.removeEventListener('kumoma:discard-draft', invalidate)
      invalidate()
    }
  }, [])

  function fileBlocked() {
    if (!locked.current) return false
    notify(jobs[locked.current], 'warning', '文件尚未接收，请稍后重新粘贴、拖入或选择。')
    return true
  }
  function begin(job: Job) {
    if (job === 'upload' ? fileBlocked() : locked.current) return false
    locked.current = job
    setJob(job)
    setMessage('')
    return true
  }
  function end() {
    locked.current = null
    setJob(null)
  }
  function persist() {
    const savedAt = Date.now()
    const ok = recovery.persist(original, {
      version: 1,
      revision: revision.current,
      savedAt,
      baseUpdatedAt: version,
      ...latest.current,
    })
    setLocalError(!ok)
    if (ok) setStamp({ label: '已存本地快照', at: savedAt })
    else setMessage('浏览器存储不可用或已满，请手动保存或导出 Markdown。')
    return ok
  }
  function update(changes: Partial<Article>, tagText?: string) {
    revision.current++
    const current = latest.current
    latest.current = { draft: { ...current.draft, ...changes }, tags: tagText ?? current.tags }
    setDraft(latest.current.draft)
    if (tagText !== undefined) setTags(tagText)
    recovery.select(null)
    setDirty(true)
    if (failed !== 'server' && failed !== 'auth') setFailed(null)
    setMessage('')
    setStamp((prev) => ({ ...prev, label: localOnly ? '本地快照待保存' : '等待自动保存' }))
  }
  function load(post: PublishedPost | null, imported?: Article) {
    sessionRef.current++
    setHeaderError(null)
    const fields = imported || (post ? editablePost(post) : blankArticle)
    const text = fields.tags.join('，')
    recovery.open(post?.slug ?? '', fields, text, !!imported)
    latest.current = { draft: fields, tags: text }
    setDraft(fields)
    setMissing(false)
    setLocalError(false)
    setTags(text)
    setRecord(post)
    setVersion(post?.updated_at ?? null)
    setEpoch((prev) => prev + 1)
    setDirty(!!imported)
    setFailed(null)
    setConflict(null)
    setComparing(false)
    setMessage('')
    setStamp(
      post
        ? { label: post.status === 'draft' ? '已存草稿' : statusLabels[post.status], at: siteInstant(post.updated_at).getTime() }
        : { label: imported ? '本地快照待保存' : '尚未保存' },
    )
  }
  function restore(saved: Recovery) {
    if (dirty && !confirm('用快照替换当前尚未保存的更改？')) return
    setHeaderError(null)
    const status = record?.status ?? (saved.draft.status === 'private' ? 'private' : 'draft')
    update({ ...saved.draft, status }, saved.tags)
    // 快照基于旧版本时不能把新拉到的时间戳当作自己的版本。
    if (record && saved.baseUpdatedAt) setVersion(saved.baseUpdatedAt)
    setEpoch((prev) => prev + 1)
    recovery.accept(saved)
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
    mode: 'manual' | 'auto' | 'overwrite' | 'copy' = 'manual',
    fields?: SaveFields,
    confirmedChange = false,
  ) {
    if (locked.current) return
    const auto = mode === 'auto'
    const copy = mode === 'copy'
    if (copy ? !missing || status !== 'draft' : missing) return
    if (auto && (conflict || plan.target !== 'server' || status !== 'draft' || snapshot)) return
    if (mode === 'overwrite' && (!conflict || conflict.intent !== status)) return
    const input = fields?.draft ?? draft
    const nextTags = fields?.tags ?? tags
    let slug = input.slug.trim() || slugifyTitle(input.title)
    if (copy) {
      const base = validSlug(slug) ? slug : slugifyTitle(input.title)
      slug = Array.from(base).slice(0, 77).join('') + '-copy-' + newDraftId().slice(0, 12)
    }
    // 接口要求标题非空。临时标题仅用于草稿，正文和第一行标题始终独立。
    const title = input.title.trim() || (status === 'draft' ? '未命名草稿 · ' + slug : '')
    if (!title) {
      setMessage('保存前请先填写文章标题。')
      return
    }
    // 与后端一致，去除首尾空白后按 Unicode 码点计数。保留输入，避免截断粘贴或输入法组字。
    if (Array.from(title).length > 150) {
      setMessage('文章标题需为 1–150 字，请缩短后再保存。')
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
    if (status !== 'published' && archived && !copy) {
      setMessage('仍有静态归档，不能转为草稿或仅自己可见。')
      return
    }
    const columns = articleColumns(input.columns, input.category)
    const columnIssue = columnsError(columns)
    if (columnIssue) {
      setMessage(columnIssue)
      return
    }
    if (conflict && mode === 'manual') {
      // 每次显式选择都重新核对目标状态，只有在对照框确认后才发出覆盖请求。
      if (fields) update({ ...input, title, slug }, nextTags)
      setConflict({ ...conflict, intent: status })
      setMessage('')
      setComparing(true)
      return
    }
    // 普通保存、快捷键和版本覆盖共用此闸门。只有当前确认面板可以授权本次下线。
    if (
      !copy &&
      status !== 'published' &&
      (published || conflict?.server.status === 'published') &&
      !confirmedChange
    ) {
      setMessage('请先确认切换文章可见范围。')
      return
    }
    if (!begin(auto ? 'autosave' : 'save')) return
    const session = sessionRef.current
    const sent = revision.current
    const editing = !!original && !copy
    const expected = mode === 'overwrite' ? conflict?.server.updated_at : version
    const body = {
      ...input,
      title,
      slug,
      status,
      category: columns[0] || '未分类',
      columns,
      // 已改名或删除的原文仍可能占有来源标识，另存副本不复用唯一键。
      ...(copy && { source_platform: null, source_id: null }),
      tags: parseTags(nextTags),
      ...(editing && { expected_updated_at: expected }),
    }
    try {
      const saved = await api<PublishedPost>(editing ? endpoint(original) : collection, {
        token,
        body,
        method: editing ? 'PUT' : 'POST',
      })
      if (session !== sessionRef.current) return
      setRecord(saved)
      setVersion(saved.updated_at)
      setConflict(null)
      setComparing(false)
      setFailed(null)
      setMissing(false)
      setLocalError(false)
      recovery.clearOwn()
      recovery.select(null)
      // 后台保存时允许继续输入。回包只确认发出时的修订，绝不替换后来的文本或重建撤销栈。
      const newer = sent !== revision.current
      if (!newer) {
        setDirty(false)
        latest.current = { draft: editablePost(saved), tags: saved.tags.join('，') }
        setDraft(latest.current.draft)
        setTags(latest.current.tags)
      }
      const label = auto
        ? '已自动保存'
        : status === 'published'
          ? published
            ? '文章已更新'
            : '文章已发布'
          : status === 'private'
            ? '已保存 · 仅自己可见'
            : '草稿已保存'
      setStamp({ label: newer ? '等待自动保存' : label, at: siteInstant(saved.updated_at).getTime() })
      // 写作中底栏的实时状态已显示结果和时间，重复的悬浮通知会盖住当前行。
      if (!auto && !active) notify(label, 'note', saved.title)
      void reload()
      return true
    } catch (e) {
      if (session !== sessionRef.current) return
      if (e instanceof ApiError && e.status === 401 && tokenRef.current !== token) return
      const server = serverConflict(e)
      if (server) {
        // 弹窗的改动只在明确提交后进入冲突版本，保证覆盖重试带上本次填写的信息。
        if (fields) update({ ...input, title, slug }, nextTags)
        setConflict({ server, intent: status, message: errorText(e) })
        setComparing(!auto || !settingsOpen)
        persist()
      } else if (fields && settingsOpen &&
          (!(e instanceof ApiError) || e.status >= 500 || e.code === 'MEDIA_UNAVAILABLE')) {
        // 失败时弹窗仍持有设置。只备份原有的未保存正文，取消时不得污染草稿。
        if (dirty) persist()
        setMessage(e instanceof ApiError && e.code === 'MEDIA_UNAVAILABLE'
          ? errorText(e) : '保存结果未确认。请联网后核对版本，发布设置仍保留在本窗口。')
      } else if (e instanceof ApiError && e.code === 'MEDIA_UNAVAILABLE') {
        const unchanged = sent === revision.current
        if (unchanged && fields) update({ ...input, title, slug }, nextTags)
        if (unchanged) setFailed('invalid')
        setDirty(true)
        persist()
        setMessage(errorText(e))
      } else if (editing && e instanceof ApiError && e.status === 404) {
        if (fields) update({ ...input, title, slug }, nextTags)
        setConflict(null)
        setComparing(false)
        setMissing(true)
        setDirty(true)
        if (persist()) setMessage('远端文章已改名或删除，变更暂存本机。')
        void reload()
      } else if (e instanceof ApiError && e.status === 401) {
        // 登录恢复只唤醒原草稿的自动保存，发布对话框继续由用户确认。
        setFailed('auth')
        if (dirty) persist()
      } else if (!(e instanceof ApiError) || e.status >= 500) {
        if (fields) update({ ...input, title, slug }, nextTags)
        setFailed('server')
        setDirty(true)
        if (persist()) setMessage('保存结果未确认，变更暂存本机。请联网后手动保存并核对版本。')
      } else {
        // Slug 占用与字段校验不改变对照版本，允许回到设置修正后再核对。
        setMessage(errorText(e))
        if (!localOnly && sent === revision.current) setFailed('invalid')
      }
    } finally {
      if (session === sessionRef.current) end()
    }
  }
  async function pull() {
    if (!conflict || !begin('load')) return
    const session = sessionRef.current
    let latestPost: PublishedPost
    let cached = false
    try {
      latestPost = await api<PublishedPost>(endpoint(conflict.server.slug), { token })
    } catch (error) {
      if (session !== sessionRef.current) return
      if (error instanceof ApiError && (error.status === 401 || error.status === 404)) {
        end()
        if (tokenRef.current !== token) return
        if (error.status === 401) {
          setMessage('验证已过期，请重新登录后再拉取。')
          return
        }
        setMissing(true)
        setConflict(null)
        setComparing(false)
        setDirty(true)
        if (persist()) setMessage('远端文章已改名或删除，变更暂存本机。')
        void reload()
        return
      }
      latestPost = conflict.server
      cached = true
    }
    if (session !== sessionRef.current) return
    end()
    load(latestPost)
    void reload()
    if (cached) {
      const warning = '未能拉取最新版，已载入冲突时的服务端副本。请联网后重新核对。'
      setMessage(warning)
      notify(warning, 'warning')
    } else notify('已拉取服务端最新版', 'note')
  }
  useEffect(() => {
    if (failed !== 'auth') return
    if (!active) {
      paused.current = true
      return
    }
    if (!paused.current) return
    paused.current = false
    setFailed(null)
  }, [active, token, failed])

  useEffect(() => {
    if (!dirty || navigating || busy || failed === 'local' || snapshot) return
    // 重新登录也遵守发布设置锁。关闭弹窗后才重新计时，期间保留本机快照。
    if (!localOnly && (failed || !active || settingsOpen)) return
    const timer = window.setTimeout(
      () => {
        if (locked.current) return
        if (localOnly) {
          if (!persist() && !failed) setFailed('local')
        } else void save('draft', 'auto')
      },
      localOnly ? 1500 : plan.delay,
    )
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
    navigating,
    settingsOpen,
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
      const query = new URLSearchParams({ expected_updated_at: p.updated_at })
      await api(endpoint(p.slug) + '?' + query, { token, method: 'DELETE' })
      if (original === p.slug) load(null)
      notify('在线版本已删除', 'note')
      void reload()
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        const warning = '文章已在别处更新，未删除。请核对刷新后的列表再操作。'
        setMessage(warning)
        notify(warning, 'warning')
        await reload()
      } else setMessage(errorText(e))
    } finally {
      end()
    }
  }

  async function loadMarkdown(files: File[], plainBody = false) {
    if (!files.length || fileBlocked()) return
    if (files.length !== 1 || !/.+\.md$/i.test(files[0].name)) {
      setHeaderError(null)
      setMessage('请一次选择一个 .md 文件。')
      return
    }
    if (dirty && !confirm('导入文件会替换当前编辑内容并放弃本稿未提交的更改，确认继续？')) return
    if (!begin('import')) return
    setHeaderError(null)
    try {
      const { importMarkdown, MarkdownHeaderError } = await import('../../lib/importMarkdown')
      const file = files[0]
      const imported = await importMarkdown(file, { plainBody }).catch((error) => {
        if (!(error instanceof MarkdownHeaderError)) throw error
        // 只保留本次候选文件，既不碰当前草稿，也不自动把元数据写进正文。
        setHeaderError({ file, message: error.message })
      })
      if (!imported) return
      // 提示属于本次导入，不能进入自动保存、快照或发布请求。
      const { warnings, ...draft } = imported
      load(null, draft)
      onImported()
      if (entries.some((p) => p.slug === imported.slug))
        setMessage('此 Slug 已存在，请修改后保存。原文章保持不变。')
      if (warnings?.length)
        notify('已导入，已调整 ' + warnings.length + ' 项', 'warning', warnings.join('。'))
      else notify('已导入本地 Markdown', 'note',
        imported.status === 'private' ? '已保留仅自己可见，确认内容后再保存。' : '已填入新草稿，确认内容后再保存。')
    } catch (e) {
      setMessage(e instanceof Error ? e.message : '读取文件失败，请检查 Markdown 内容。')
    } finally {
      end()
    }
  }
  function saveStatus() {
    if (busy) return busy
    if (localError) return '本机快照失败，请导出 Markdown'
    if (conflict) return '版本冲突 · 自动保存已暂停'
    if (snapshot) return '等待确认本地快照'
    if (failed === 'server' || missing) return '变更暂存本机 · 等待手动保存'
    if (failed) return '保存失败'
    if (dirty && (!titleLength || titleLength > 150)) {
      const reason = titleLength ? '标题超长' : '缺少标题'
      return reason + (stamp.label === '已存本地快照' ? '，已暂存本机' : '，待暂存本机')
    }
    if (dirty && !localOnly) return '等待自动保存'
    return stamp.label
  }
  return {
    entries,
    loading: !data && !error,
    leave,
    reload,
    error,
    draft,
    titleLength,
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
    headerError,
    dismissHeaderError: () => setHeaderError(null),
    status: saveStatus(),
    savedAt: stamp.at,
    conflict,
    comparing,
    missing,
    setComparing,
    pull,
    snapshot,
    canDiscardSnapshot: recovery.canDiscard,
    deleteSnapshot: recovery.deleteSnapshot,
    choices: recovery.choices,
    selectSnapshot: recovery.select,
    restore,
    discard,
  }
}
