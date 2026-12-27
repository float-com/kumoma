import { siteDateTime } from '../../lib/siteDate.ts'
import { useRef, useState, type SubmitEvent } from 'react'
import { ArrowUpRight, ImagePlus, Send, Trash2 } from 'lucide-react'
import { api, ApiError, errorText, upload, uploadSummary, type OnlineNote } from '../../lib/api'
import { useRemote } from '../../lib/remote'
import { notify } from '../../lib/feedback'

export default function NoteDesk({ token, setDirty }: { token: string; setDirty: (dirty: boolean) => void }) {
  const { data: notes = [], reload, error } = useRemote<OnlineNote[]>('/api/notes')
  const [image, setImage] = useState('')
  const locked = useRef(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  async function perform(task: () => Promise<void>) {
    if (locked.current) return
    locked.current = true
    setBusy(true)
    setMessage('')
    try {
      await task()
    } catch (e) {
      setMessage(errorText(e))
      if (e instanceof ApiError && e.status === 409) await reload()
    } finally {
      locked.current = false
      setBusy(false)
    }
  }
  function send(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const fields = Object.fromEntries(new FormData(form))
    void perform(async () => {
      await api('/api/studio/notes', {
        method: 'POST',
        token,
        body: { ...fields, image: image || null, link: fields.link || null },
      })
      form.reset()
      setImage('')
      setDirty(false)
      notify('微动态已发布', 'note')
      await reload()
    })
  }
  function remove(note: OnlineNote) {
    if (!confirm('确定删除这条动态？')) return
    void perform(async () => {
      const identity = new URLSearchParams({ expected_created_at: note.created_at })
      await api('/api/studio/notes/' + note.id + '?' + identity, { method: 'DELETE', token })
      notify('动态已删除', 'note')
      await reload()
    })
  }
  return (
    <div className="note-desk">
      <form className="panel" onSubmit={send} onChange={() => setDirty(true)}>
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
                  const file = e.target.files?.[0]
                  if (file)
                    void perform(async () => {
                      const media = await upload(file, token)
                      setDirty(true)
                      setImage(media.url)
                      notify('配图已上传', 'note', uploadSummary([media]))
                    })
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
            {n.image && <img loading="lazy" src={n.image} alt="" width={64} height={56} />}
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
