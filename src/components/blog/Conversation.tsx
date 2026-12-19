import { useEffect, useState, type SubmitEvent } from 'react'
import { Heart, MessageCircle, Send } from 'lucide-react'
import { api, errorText, plain, type PublishedPost, type Reply } from '../../lib/api'
import WebsiteField from '../layout/WebsiteField'
import { useRemote } from '../../lib/remote'
import { notify } from '../../lib/feedback'

export default function Conversation({ slug, initialLikes }: { slug: string; initialLikes?: number }) {
  const path = '/api/posts/' + encodeURIComponent(slug)
  const { data, error, reload } = useRemote<Reply[]>(path + '/comments', undefined, 30000)
  const [likes, setLikes] = useState(initialLikes)
  const [likeBusy, setLikeBusy] = useState(false)
  const [posting, setPosting] = useState(false)
  const [message, setMessage] = useState('')
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    if (initialLikes !== undefined) return
    const controller = new AbortController()
    void api<PublishedPost>(path, { signal: controller.signal })
      .then((p) => setLikes(p.likes))
      .catch(() => {})
    return () => controller.abort()
  }, [initialLikes, path, retry])
  async function like() {
    setLikeBusy(true)
    try {
      const result = await api<{ likes: number }>(path + '/like', { method: 'POST' })
      setLikes(result.likes)
      notify('谢谢你的喜欢', 'note')
    } catch (e) {
      notify(errorText(e), 'warning')
    } finally {
      setLikeBusy(false)
    }
  }
  async function post(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const data = new FormData(form)
    const nickname = String(data.get('nickname') || '').trim()
    const content = String(data.get('content') || '').trim()
    if (!nickname || !content) {
      setMessage('请填写昵称和评论。')
      return
    }
    setPosting(true)
    setMessage('')
    try {
      await api<Reply>(path + '/comments', {
        method: 'POST',
        body: { nickname, content, website: data.get('website') || '' },
      })
      form.reset()
      notify('评论已发表', 'note')
      await reload()
    } catch (e) {
      setMessage(errorText(e))
    } finally {
      setPosting(false)
    }
  }
  return (
    <section className="conversation" aria-label="文章互动">
      <div className="section-head">
        <h2>
          <MessageCircle size={19} />
          读者留言 <small>{data?.length ?? '—'}</small>
        </h2>
        <button
          className="like-btn cut"
          type="button"
          onClick={like}
          disabled={likeBusy || likes === undefined}
        >
          <Heart size={17} />
          点赞 <b>{likes ?? '—'}</b>
        </button>
      </div>
      {(error || (likes === undefined && data)) && (
        <p className="sync-info">
          文章互动暂时离线。{' '}
          <button
            type="button"
            onClick={() => {
              void reload()
              setRetry(retry + 1)
            }}
          >
            重试
          </button>
        </p>
      )}
      {data && (
        <>
          <form onSubmit={post}>
            <WebsiteField />
            <label>
              昵称
              <input
                name="nickname"
                autoComplete="nickname"
                required
                maxLength={24}
                placeholder="怎么称呼你？"
              />
            </label>
            <label>
              评论
              <textarea name="content" required rows={3} maxLength={600} placeholder="想聊点什么？" />
            </label>
            <div className="section-head">
              <small>无需登录，评论将公开显示。</small>
              <button type="submit" disabled={posting} className="btn primary cut">
                <Send size={15} />
                {posting ? '发表中…' : '发表评论'}
              </button>
            </div>
            {message && <p role="alert">{message}</p>}
          </form>
          <ol>
            {data.map((reply) => (
              <li key={reply.id}>
                <strong>{plain(reply.nickname)}</strong>
                <time dateTime={reply.created_at}>
                  {new Date(reply.created_at).toLocaleString('zh-CN')}
                </time>
                <p>{plain(reply.content)}</p>
              </li>
            ))}
          </ol>
        </>
      )}
    </section>
  )
}
