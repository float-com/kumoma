import { siteDateTime } from '../../lib/siteDate.ts'
import { imageReferrerPolicy } from '../../lib/mediaPolicy'
import { useRef, useState, type SubmitEvent } from 'react'
import { ArrowUpRight, ImagePlus, Send, Trash2 } from 'lucide-react'
import {
  api,
  ApiError,
  errorText,
  submissionError,
  upload,
  uploadSummary,
  type OnlineNote,
} from '../../lib/api'
import { useRemote } from '../../lib/remote'
import { notify } from '../../lib/feedback'
import { useFormRevision } from './useFormRevision'

type Props = {
  token: string
  setDirty: (dirty: boolean) => void
  setUploading: (uploading: boolean) => void
}

export default function NoteDesk({ token, setDirty, setUploading }: Props) {
  const { data: notes = [], reload, error } = useRemote<OnlineNote[]>('/api/notes')
  const [image, setImage] = useState('')
  const locked = useRef(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const { changed, checkpoint, session } = useFormRevision(token, setDirty, () => {
    locked.current = false
    setBusy(false)
    setUploading(false)
  })
  async function perform(task: (current: () => boolean) => Promise<void>, describe = errorText) {
    if (locked.current) return
    const current = checkpoint()
    const sameSession = session()
    locked.current = true
    setBusy(true)
    setMessage('')
    try {
      await task(current)
    } catch (e) {
      if (!current()) return
      setMessage(describe(e))
      if (e instanceof ApiError && e.status === 409 && e.code !== 'MEDIA_UNAVAILABLE') await reload()
    } finally {
      if (sameSession()) {
        locked.current = false
        setBusy(false)
      }
    }
  }
  function send(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const fields = Object.fromEntries(new FormData(form))
    void perform(async (current) => {
      await api('/api/studio/notes', {
        method: 'POST',
        token,
        body: { ...fields, image: image || null, link: fields.link || null },
      })
      if (!current()) return
      form.reset()
      setImage('')
      setDirty(false)
      notify('微动态已发布', 'note')
      await reload()
    }, submissionError)
  }
  function remove(note: OnlineNote) {
    if (!confirm('确定删除这条动态？')) return
    void perform(async (current) => {
      const identity = new URLSearchParams({ expected_created_at: note.created_at })
      await api('/api/studio/notes/' + note.id + '?' + identity, { method: 'DELETE', token })
      if (!current()) return
      notify('动态已删除', 'note')
      await reload()
    })
  }
  return (
    <div className="note-desk">
      <form className="panel" onSubmit={send} onChange={changed}>
        <fieldset disabled={busy}>
          <h2>记下此刻</h2>
          <div className="note-fields">
            <label>
              标签
              <input name="tag" required maxLength={32} defaultValue="建站日常" />
            </label>
            <label>
              心情
              <input name="mood" required maxLength={32} defaultValue="晴朗" />
            </label>
          </div>
          <label>
            动态内容
            <textarea name="content" required maxLength={800} rows={6} placeholder="最近在做什么？" />
          </label>
          <label>
            相关链接
            <input name="link" placeholder="/works/ 或 https://" />
          </label>
          <label>
            图片地址
            <input
              name="image"
              value={image}
              onChange={(e) => setImage(e.target.value)}
              placeholder="可选，也可以直接上传"
            />
          </label>
          {message && <p role="alert">{message}</p>}
          <div className="section-head">
            <label className="file-label">
              <ImagePlus size={16} />
              上传配图
              <input
                type="file"
                disabled={busy}
                accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={(e) => {
                  e.stopPropagation()
                  const file = e.target.files?.[0]
                  if (file && !locked.current) {
                    // 上传期间也要保留表单。只有回填成功才把干净表单标为已修改。
                    const input = e.currentTarget
                    const sameSession = session()
                    setUploading(true)
                    void perform(async (current) => {
                      const media = await upload(file, token).catch((error) => {
                        if (current() && input.closest('[hidden]')) notify(errorText(error), 'warning')
                        throw error
                      })
                      if (!current()) return
                      changed()
                      setImage(media.url)
                      notify('配图已上传', 'note', uploadSummary([media]))
                    }).finally(() => {
                      // 切换标签只隐藏表单。退出后旧表单已卸载，迟到的响应不能解除新会话的上传锁。
                      if (sameSession() && input.isConnected) setUploading(false)
                    })
                  }
                  e.target.value = ''
                }}
              />
            </label>
            <button className="btn primary cut" type="submit" disabled={busy}>
              <Send size={16} />
              发布动态
            </button>
          </div>
        </fieldset>
      </form>
      <section className="panel desk-list">
        <div className="section-head">
          <h2>已发布动态</h2>
          <a className="more" href="/notes/">
            时间流
            <ArrowUpRight size={16} />
          </a>
        </div>
        {error && (
          <p role="alert">
            {error} <button onClick={reload}>重试</button>
          </p>
        )}
        {!notes.length && !error && <p className="blank-row">暂无在线动态。静态随记继续由配置文件维护。</p>}
        {notes.map((n) => (
          <div className="desk-row" key={n.id}>
            {n.image && <img loading="lazy" src={n.image} referrerPolicy={imageReferrerPolicy(n.image)} alt="" width={64} height={56} />}
            <div>
              <strong>
                {n.tag} · {n.mood}
              </strong>
              <small>{siteDateTime(n.created_at)}</small>
              <p>{n.content}</p>
            </div>
            <button className="more" disabled={busy} onClick={() => remove(n)}>
              <Trash2 size={15} />
              删除
            </button>
          </div>
        ))}
      </section>
    </div>
  )
}
