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
  type Article,
  type GuestPaper,
  type Media,
  type Reply,
} from '../../lib/api'
import { useRemote } from '../../lib/remote'
import { imageReferrerPolicy } from '../../lib/mediaPolicy'
import { copyText, notify } from '../../lib/feedback'
import { statusLabels } from '../../lib/studioSnapshots'
import Dialog from '../layout/Dialog'
import { useMediaPages } from './useMediaPages'
import { useSessionGuard } from './useFormRevision'

type References = {
  code: 'MEDIA_IN_USE'
  posts: Pick<Article, 'title' | 'slug' | 'status'>[]
  notes: number[]
  settings?: string[]
}

function mediaReferences(error: unknown) {
  if (!(error instanceof ApiError) || error.status !== 409) return
  const detail = error.data as References | undefined
  if (detail?.code !== 'MEDIA_IN_USE' || !Array.isArray(detail.posts) || !Array.isArray(detail.notes)) return
  return detail
}

function Empty({ error, count }: { error: string; count: number | undefined }) {
  if (error) return <p role="alert">{error}</p>
  if (count === undefined) return <p className="blank-row">正在读取…</p>
  return count ? null : <p className="blank-row">还没有记录。</p>
}

export default function Moderation({ token, mode, suspended = false }: {
  token: string
  mode?: 'media' | 'discussion'
  suspended?: boolean
}) {
  const papers = useRemote<GuestPaper[]>(mode === 'media' ? '' : '/api/guestbook')
  const comments = useRemote<Reply[]>(mode === 'media' ? '' : '/api/studio/comments', token)
  const photos = useMediaPages(token, mode !== 'discussion')
  const [conflict, setConflict] = useState<{ photo: Media; refs: References } | null>(null)
  const [busy, setBusy] = useState(false)
  const locked = useRef(false)
  const [error, setError] = useState('')
  const session = useSessionGuard(token, () => {
    locked.current = false
    setBusy(false)
    setConflict(null)
  })
  function reload() {
    void papers.reload()
    void comments.reload()
    void photos.reload()
  }
  async function perform(
    task: () => Promise<unknown>,
    done: string,
    refresh: () => Promise<void>,
    photo?: Media,
  ) {
    if (locked.current) return
    const current = session()
    locked.current = true
    setBusy(true)
    setError('')
    try {
      const detail = await task()
      if (!current()) return
      notify(done, 'note', typeof detail === 'string' ? detail : undefined)
      if (photo) photos.remove(photo)
      else await refresh()
    } catch (e) {
      if (!current()) return
      const refs = photo && mediaReferences(e)
      if (photo && refs) {
        setConflict({ photo, refs })
        return
      }
      setError(errorText(e))
      notify(errorText(e), 'warning')
      if (photo || (e instanceof ApiError && e.status === 409)) await refresh()
    } finally {
      if (current()) {
        locked.current = false
        setBusy(false)
      }
    }
  }
  function remove(kind: 'guestbook' | 'comments', row: GuestPaper | Reply) {
    if (locked.current || !confirm('确定永久删除这条留言？')) return
    const refresh = { guestbook: papers.reload, comments: comments.reload }
    const identity = new URLSearchParams({ expected_created_at: row.created_at })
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
  function removePhoto(photo: Media, force = false) {
    if (locked.current) return
    if (force) {
      if (photo !== conflict?.photo) return
      setConflict(null)
    } else if (!confirm('确认永久删除文件“' + photo.filename + '”？')) return
    const identity = new URLSearchParams({ expected_url: photo.url })
    if (force) identity.set('force', 'true')
    void perform(
      () =>
        api('/api/studio/media/' + photo.id + '?' + identity, {
          token,
          method: 'DELETE',
          timeout: 15000,
        }),
      '已删除',
      photos.reload,
      photo,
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
      {mode !== 'media' && (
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
      )}
      {mode !== 'discussion' && (
        <section className="panel desk-list media-desk">
          <div className="section-head">
            <h2>
              图床与附件 <small>{photos.total ?? '—'} 项</small>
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
          <p className="sync-info">只有站长能管理文件。拿到链接的访客可以查看文件，请勿上传私密资料。</p>
          <input
            type="search"
            className="media-search"
            aria-label="搜索图床"
            placeholder="按文件名或地址搜索"
            value={photos.search}
            disabled={busy}
            onChange={(e) => photos.setSearch(e.target.value)}
          />
          {photos.error && (
            <p role="alert">
              {photos.error}{' '}
              <button type="button" className="more" disabled={busy} onClick={() => void photos.retry()}>
                重试
              </button>
            </p>
          )}
          {!photos.loading && !photos.error && !photos.data?.length && (
            <p className="blank-row">{photos.search.trim() ? '没有匹配的文件。' : '还没有记录。'}</p>
          )}
          <div className="media-shelf">
            {photos.data?.map((photo) => {
              const image = photo.mime_type.startsWith('image/')
              const type = photo.mime_type.split('/')[1]?.toUpperCase() || '文件'
              const md = image ? '![配图](' + photo.url + ')' : photo.url
              return (
                <article key={photo.id} data-deleting={photo.deleting || undefined}>
                  <a
                    href={photo.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    referrerPolicy={imageReferrerPolicy(photo.url)}
                  >
                    {photo.deleting ? (
                      <span className="media-kind">清理待确认<small>查看存储状态 ↗</small></span>
                    ) : image ? (
                      <img
                        src={photo.url}
                        alt={photo.filename}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy={imageReferrerPolicy(photo.url)}
                      />
                    ) : (
                      <span className="media-kind">
                        {type}
                        <small>打开附件 ↗</small>
                      </span>
                    )}
                  </a>
                  <strong title={photo.filename}>{photo.filename}</strong>
                  <small>
                    {type} · {(photo.size_bytes / 1024).toFixed(1)} KB · {siteDate(photo.created_at)}
                  </small>
                  <code>{md}</code>
                  <div className="section-head">
                    <button
                      className="more"
                      disabled={photo.deleting}
                      onClick={(e) =>
                        void copyText(
                          md,
                          image ? 'Markdown' : '文件地址',
                          e.currentTarget.closest('article')!.querySelector('code')!,
                        )
                      }
                    >
                      <Copy size={14} />
                      {image ? '复制 Markdown' : '复制链接'}
                    </button>
                    <button className="more" disabled={busy || photos.loading} onClick={() => void removePhoto(photo)}>
                      <Trash2 size={14} />
                      {photo.deleting ? '待重试清理' : '删除'}
                    </button>
                  </div>
                </article>
              )
            })}
          </div>
          <div className="media-pagination">
            {photos.loading ? (
              <span role="status">正在读取文件…</span>
            ) : (
              photos.more &&
              !photos.error && (
                <button
                  className="btn outline"
                  type="button"
                  disabled={busy}
                  onClick={() => void photos.next()}
                >
                  加载更多
                </button>
              )
            )}
            {!!photos.data?.length && (
              <small>
                已显示 {photos.data.length} / {photos.total} 项
              </small>
            )}
          </div>
        </section>
      )}
      {conflict && (
        <Dialog title="文件仍在使用" suspended={suspended} variant="media-conflict" close={() => setConflict(null)}>
          <div className="media-warning">
            <strong>{conflict.photo.filename}</strong>
            <p>该文件仍被引用。强制删除后，以下位置将无法加载文件。</p>
            {!!(conflict.refs.posts.length || conflict.refs.notes.length) && (
              <p>{[
                conflict.refs.posts.length && `${conflict.refs.posts.length} 篇文章`,
                conflict.refs.notes.length && `${conflict.refs.notes.length} 条微动态`,
              ].filter(Boolean).join('和')}</p>
            )}
            <ul>
              {!!conflict.refs.settings?.length && (
                <li>
                  <strong>站点配置 · {conflict.refs.settings.join('、')}</strong>
                </li>
              )}
              {conflict.refs.posts.map((post) => (
                <li key={post.slug}>
                  《{post.title}》 · {statusLabels[post.status]}
                </li>
              ))}
              {!!conflict.refs.notes.length && <li>微动态编号 · {conflict.refs.notes.join('、')}</li>}
            </ul>
            <div className="actions">
              <button type="button" className="btn outline" data-initial onClick={() => setConflict(null)}>
                取消
              </button>
              <button
                type="button"
                className="btn outline"
                disabled={busy}
                onClick={() => void removePhoto(conflict.photo, true)}
              >
                确认强制删除
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </div>
  )
}
