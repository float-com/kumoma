import { siteDate, siteDateTime } from '../../lib/siteDate.ts'
import { useRef, useState } from 'react'
import { Copy, ImagePlus, Pin, PinOff, RefreshCw, Trash2 } from 'lucide-react'
import {
  api,
  ApiError,
  errorText,
  plain,
  upload,
  uploadSummary,
  type GuestPaper,
  type Media,
  type Reply,
} from '../../lib/api'
import { useRemote } from '../../lib/remote'
import { copyText, notify } from '../../lib/feedback'

function Empty({ error, count }: { error: string; count: number | undefined }) {
  if (error) return <p role="alert">{error}</p>
  if (count === undefined) return <p className="blank-row">正在读取…</p>
  return count ? null : <p className="blank-row">还没有记录。</p>
}

export default function Moderation({ token }: { token: string }) {
  const papers = useRemote<GuestPaper[]>('/api/guestbook')
  const comments = useRemote<Reply[]>('/api/studio/comments', token)
  const photos = useRemote<Media[]>('/api/studio/media', token)
  const [busy, setBusy] = useState(false)
  const locked = useRef(false)
  const [error, setError] = useState('')
  function reload() {
    void papers.reload()
    void comments.reload()
    void photos.reload()
  }
  async function perform(task: () => Promise<unknown>, done: string, refresh: () => Promise<void>) {
    if (locked.current) return
    locked.current = true
    setBusy(true)
    setError('')
    try {
      const detail = await task()
      notify(done, 'note', typeof detail === 'string' ? detail : undefined)
      await refresh()
    } catch (e) {
      setError(errorText(e))
      notify(errorText(e), 'warning')
      if (e instanceof ApiError && e.status === 409) await refresh()
    } finally {
      locked.current = false
      setBusy(false)
    }
  }
  function remove(kind: 'guestbook' | 'comments' | 'media', row: GuestPaper | Reply | Media) {
    if (locked.current) return
    const warning =
      kind === 'media'
        ? '删除这张图片后，引用它的文章和动态将无法加载图片。确认删除？'
        : '确定永久删除这条留言？'
    if (!confirm(warning)) return
    const refresh = { guestbook: papers.reload, comments: comments.reload, media: photos.reload }
    const identity = new URLSearchParams(
      kind === 'media' && 'url' in row ? { expected_url: row.url } : { expected_created_at: row.created_at },
    )
    void perform(
      () =>
        api('/api/studio/' + kind + '/' + row.id + '?' + identity, {
          token,
          method: 'DELETE',
          timeout: 15000,
        }),
      '已删除',
      refresh[kind],
    )
  }
  function pin(p: GuestPaper) {
    const identity = new URLSearchParams({ expected_created_at: p.created_at })
    void perform(
      () =>
        api('/api/studio/guestbook/' + p.id + '/pin?' + identity, {
          token,
          method: 'PATCH',
          body: { is_pinned: !p.is_pinned },
        }),
      p.is_pinned ? '已取消置顶' : '纸笺已置顶',
      papers.reload,
    )
  }
  return (
    <div className="moderation">
      <div className="section-head">
        <span className="mono">COMMUNITY // MEDIA</span>
        <button className="more" type="button" disabled={busy} onClick={reload}>
          <RefreshCw size={15} />
          刷新记录
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="moderation-lists">
        <section className="panel desk-list">
          <h2>
            公开纸笺 <small>{papers.data?.length ?? '—'}</small>
          </h2>
          <Empty count={papers.data?.length} error={papers.error} />
          {papers.data?.map((p) => (
            <div className="desk-row" key={p.id}>
              <div>
                <strong>
                  {plain(p.nickname)} · {plain(p.mood)}
                </strong>
                <small>{siteDateTime(p.created_at)}</small>
                <p>{plain(p.content)}</p>
              </div>
              <button disabled={busy} className="more" onClick={() => pin(p)}>
                {p.is_pinned ? <PinOff size={14} /> : <Pin size={14} />}
                {p.is_pinned ? '取消置顶' : '置顶'}
              </button>
              <button disabled={busy} className="more" onClick={() => remove('guestbook', p)}>
                <Trash2 size={14} />
                删除
              </button>
            </div>
          ))}
        </section>
        <section className="panel desk-list">
          <h2>
            文章评论 <small>{comments.data?.length ?? '—'}</small>
          </h2>
          <Empty count={comments.data?.length} error={comments.error} />
          {comments.data?.map((c) => (
            <div className="desk-row" key={c.id}>
              <div>
                <strong>
                  {plain(c.nickname)} · 《{c.title}》
                </strong>
                <small>{siteDateTime(c.created_at)}</small>
                <p>{plain(c.content)}</p>
              </div>
              <button disabled={busy} className="more" onClick={() => remove('comments', c)}>
                <Trash2 size={14} />
                删除
              </button>
            </div>
          ))}
        </section>
      </div>
      <section className="panel desk-list media-desk">
        <div className="section-head">
          <h2>
            私有图床 <small>{photos.data?.length ?? '—'} 张</small>
          </h2>
          <label className="file-label">
            <ImagePlus size={16} />
            上传图片
            <input
              type="file"
              disabled={busy}
              accept="image/png,image/jpeg,image/webp,image/gif"
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file)
                  void perform(
                    async () => uploadSummary([await upload(file, token)]),
                    '图片已入库',
                    photos.reload,
                  )
                e.target.value = ''
              }}
            />
          </label>
        </div>
        <p className="sync-info">只有站长能管理图床。拿到图片链接的访客可以查看原图，请勿上传私密资料。</p>
        <Empty count={photos.data?.length} error={photos.error} />
        <div className="media-shelf">
          {photos.data?.map((photo) => {
            const md = '![配图](' + photo.url + ')'
            return (
              <article key={photo.id}>
                <a href={photo.url} target="_blank" rel="noopener">
                  <img src={photo.url} alt={photo.filename} loading="lazy" />
                </a>
                <small>
                  {photo.mime_type.split('/')[1].toUpperCase()} · {(photo.size_bytes / 1024).toFixed(1)} KB ·{' '}
                  {siteDate(photo.created_at)}
                </small>
                <code>{md}</code>
                <div className="section-head">
                  <button
                    className="more"
                    onClick={(e) =>
                      void copyText(
                        md,
                        'Markdown',
                        e.currentTarget.closest('article')!.querySelector('code')!,
                      )
                    }
                  >
                    <Copy size={14} />
                    复制 Markdown
                  </button>
                  <button className="more" disabled={busy} onClick={() => remove('media', photo)}>
                    <Trash2 size={14} />
                    删除
                  </button>
                </div>
              </article>
            )
          })}
        </div>
      </section>
    </div>
  )
}
