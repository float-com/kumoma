import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { api, ApiError, errorText, type Media } from '../../lib/api'
import { isPersonal } from '../../config/mode'
import type { Snapshot } from '../../lib/showcase'
import type { SettingKey, SettingsProps } from './studioTabs'
import { confirmVideo, uploadManaged, type RememberTicket, type UploadKind, type VideoTicket } from './mediaUpload'

export type Transfer = {
  active?: { name: string; file: string; progress?: number }
  start: (name: string, files: File[], kind: UploadKind, receive: (items: Media[]) => void, remember?: RememberTicket) => void
  retryVideo: (ticket: VideoTicket, receive: (items: Media[]) => void, remember: RememberTicket) => void
  warn: (message: string) => void
}
type Job = 'load' | 'save' | 'upload'
type FormState<T> = { value: T; version: string | null; configured: boolean }
type ResponseData<T> = (Snapshot<T> | { configured: false; updated_at?: string | null }) & {
  synced?: { resume: number; posts: number }
}

function unpack<T extends object>(data: ResponseData<T>, defaults: () => T): FormState<T> {
  const { configured, updated_at, synced: _synced, ...fields } = data
  if (configured !== false && (configured !== true || !updated_at))
    throw new ApiError('未取得配置版本，请重试。', 502)
  return {
    value: configured ? (fields as T) : defaults(),
    version: updated_at ?? null,
    configured,
  }
}

// 一次确认对应一份完整配置和一枚版本戳。只有成功读取或写入才替换本机表单。
export function useSiteSettings<T extends object>(
  { section, token, setDirty, setSaving, setUploading }: SettingsProps<SettingKey | 'columns'>,
  defaults: () => T,
) {
  const [saved, setSaved] = useState<FormState<T>>()
  const [draft, setDraft] = useState<T>()
  const [job, setJob] = useState<Job>()
  const [active, setActive] = useState<Transfer['active']>()
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [conflict, setConflict] = useState(false)
  const lock = useRef<AbortController | null>(null)
  const path = section === 'columns' ? '/api/studio/columns' : '/api/' + section
  const readToken = section === 'columns' ? token : undefined
  const previousToken = useRef(readToken)
  const value = draft ?? saved?.value

  useLayoutEffect(
    () => () => {
      lock.current?.abort()
      lock.current = null
    },
    [],
  )

  async function perform(type: Job, work: (signal: AbortSignal) => Promise<void>) {
    if (lock.current) return false
    const controller = new AbortController()
    lock.current = controller
    const { signal } = controller
    setError('')
    setMessage('')
    setJob(type)
    if (type === 'upload') setUploading(true)
    if (type === 'save') setSaving(true)
    try {
      await work(signal)
      return !signal.aborted
    } catch (err) {
      if (signal.aborted) return false
      if (type === 'save' && err instanceof ApiError && err.status === 409 && err.code !== 'MEDIA_UNAVAILABLE') {
        setConflict(true)
      } else {
        setError(errorText(err))
      }
      return false
    } finally {
      if (!signal.aborted) {
        if (type === 'upload') setUploading(false)
        if (type === 'save') setSaving(false)
        setJob(undefined)
        setActive(undefined)
        lock.current = null
      }
    }
  }

  function accept(data: ResponseData<T>) {
    setSaved(unpack(data, defaults))
    setDraft(undefined)
    setDirty(false)
    setConflict(false)
  }
  function load() {
    if (draft && !confirm('读取线上最新版会替换本页未保存的修改，确定继续？')) return
    return perform('load', async (signal) => {
      const data = await api<ResponseData<T>>(path, { signal, token: readToken })
      if (!signal.aborted) accept(data)
    })
  }
  useEffect(() => {
    void load()
  }, [path])
  useEffect(() => {
    const renewed = !!readToken && previousToken.current !== readToken
    previousToken.current = readToken
    if (!renewed || saved || draft) return
    // 其他请求可能先触发续登。只替换旧令牌的初读，保存、上传仍由原任务收尾。
    if (job === 'load' && lock.current) {
      lock.current.abort()
      lock.current = null
      void load()
    } else if (error && !job && !lock.current) void load()
  }, [readToken])

  function edit(next: T) {
    setDraft(next === saved?.value ? undefined : next)
    setDirty(next !== saved?.value)
    setError('')
    setMessage('')
  }

  async function save(reset = false) {
    if (!saved || !value || conflict) return false
    if (reset) {
      const prompt = isPersonal
        ? '确定清空在线简历？已发布的简历将下架，未保存的修改会丢失，已上传文件保留在图床。'
        : '确定还原为默认示例？当前在线简历和未保存的修改会被替换，已上传文件保留在图床。'
      if (section !== 'resume' || !confirm(prompt)) return false
    }
    return perform('save', async (signal) => {
      const body = { ...(reset ? { reset: true } : value), expected_updated_at: saved.version }
      const data = await api<ResponseData<T>>('/api/studio/' + section, { token, method: 'PUT', signal, body })
      if (signal.aborted) return
      accept(data)
      if (section === 'columns' || section === 'resume') {
        if (typeof window !== 'undefined' && window.BroadcastChannel) {
          try {
            const channel = new BroadcastChannel('kumoma-' + section)
            try {
              channel.postMessage('refresh')
            } finally {
              channel.close()
            }
          } catch {
            // 受限窗口可能禁止跨标签通信，不能将已提交的保存误报为失败。
          }
        }
      } else if (typeof document !== 'undefined') {
        document.dispatchEvent(new CustomEvent('kumoma:catalog-saved', { detail: section }))
      }
      const updated = data.synced
      setMessage(
        updated
          ? `已保存，已同步更新 ${updated.resume} 条简历经历、${updated.posts} 篇关联文章。`
          : reset
            ? isPersonal ? '已清空在线简历。' : '已还原为默认示例。'
            : '已保存，公开页面已更新。',
      )
    })
  }
  const transfer: Transfer = {
    active,
    warn: setError,
    retryVideo(ticket, receive, remember) {
      void perform('upload', async (signal) => {
        const item = await confirmVideo(ticket, token, signal, remember)
        signal.throwIfAborted()
        receive([item])
        setMessage('视频已确认，保存后在公开页面生效。')
      })
    },
    start(name, files, kind, receive, remember) {
      if (!files.length) return
      void perform('upload', async (signal) => {
        const result: Media[] = []
        try {
          // 截图按选择顺序逐张上传，避免并发占满连接。失败时保留已完成的图片。
          for (const file of files) {
            const show = (progress?: number) => {
              if (!signal.aborted) setActive({ name, file: file.name, progress })
            }
            show()
            const media = await uploadManaged(kind, file, token, signal, show, remember)
            signal.throwIfAborted()
            result.push(media)
          }
        } finally {
          if (result.length && !signal.aborted) receive(result)
        }
        setMessage('已上传 ' + result.length + ' 个文件，保存后在公开页面生效。')
      })
    },
  }
  return {
    value,
    original: saved?.value,
    dirty: !!draft,
    version: saved?.version,
    configured: saved?.configured,
    job,
    error,
    message,
    conflict,
    transfer,
    edit,
    save,
    load,
  }
}
