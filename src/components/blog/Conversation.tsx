import { siteDateTime } from '../../lib/siteDate.ts'
import { useEffect, useRef, useState, type SubmitEvent } from 'react'
import { Heart, MessageCircle, Send } from 'lucide-react'
import { api, errorText, submissionError, plain, type PublishedPost, type Reply } from '../../lib/api'
import WebsiteField from '../layout/WebsiteField'
import { useRemote } from '../../lib/remote'
import { notify } from '../../lib/feedback'

export default function Conversation({ slug, initialLikes }: { slug: string; initialLikes?: number }) {
  const path = '/api/posts/' + encodeURIComponent(slug)
  const { data, error, reload } = useRemote<Reply[]>(path + '/comments', undefined, 30000)
  const [likes, setLikes] = useState(initialLikes)
  const [likeError, setLikeError] = useState(false)
  const likeRequest = useRef<AbortController | null>(null)
  const liking = useRef(false)
  const submission = useRef<AbortController | null>(null)
  const [likeBusy, setLikeBusy] = useState(false)
  const [posting, setPosting] = useState(false)
  const [message, setMessage] = useState('')
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    setPosting(false)
    setMessage('')
    return () => {
      submission.current?.abort()
      submission.current = null
    }
  }, [path])
  useEffect(() => {
    const controller = new AbortController()
    likeRequest.current = controller
    liking.current = false
    setLikes(initialLikes)
    setLikeError(false)
    setLikeBusy(false)
    if (initialLikes === undefined) {
      void api<PublishedPost>(path, { signal: controller.signal })
        .then((p) => {
          if (!controller.signal.aborted) setLikes(p.likes)
        })
        .catch(() => {
          if (!controller.signal.aborted) setLikeError(true)
        })
    }
    return () => controller.abort()
  }, [initialLikes, path, retry])
  async function like() {
    const signal = likeRequest.current?.signal
    if (!signal || signal.aborted || liking.current) return
    liking.current = true
    setLikeBusy(true)
    try {
      const result = await api<{ likes: number }>(path + '/like', { method: 'POST', signal })
      if (signal.aborted) return
      setLikes(result.likes)
      notify('谢谢你的喜欢', 'note')
    } catch (e) {
      if (!signal.aborted) notify(errorText(e), 'warning')
    } finally {
      if (!signal.aborted) {
        liking.current = false
        setLikeBusy(false)
      }
    }
  }
  async function post(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault()
    if (submission.current) return
    const form = e.currentTarget
    const data = new FormData(form)
    const nickname = String(data.get('nickname') || '').trim()
    const content = String(data.get('content') || '').trim()
    if (!nickname || !content) {
      setMessage('请填写昵称和评论。')
      return
    }
    const controller = new AbortController()
    submission.current = controller
    setPosting(true)
    setMessage('')
    try {
      await api<Reply>(path + '/comments', {
        method: 'POST',
        signal: controller.signal,
        body: { nickname, content, website: data.get('website') || '' },
      })
      if (controller.signal.aborted) return
      form.reset()
      notify('评论已发表', 'note')
      await reload()
    } catch (e) {
      if (!controller.signal.aborted) setMessage(submissionError(e))
    } finally {
      if (submission.current === controller) {
        submission.current = null
        setPosting(false)
      }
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
      {(error || likeError) && (
        <p className="sync-info">
          {error && likeError ? '评论和点赞暂时离线。' : error ? '评论暂时离线。' : '点赞暂时离线。'}{' '}
          <button
            type="button"
            onClick={() => {
              if (error) void reload()
              if (likeError) setRetry((attempt) => attempt + 1)
            }}
          >
            重试
          </button>
        </p>
      )}
      {data && (
        <>
          <form onSubmit={post}>
            <fieldset disabled={posting}>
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
                <small title="无需登录。部分表情占两格，接口最多 600 个 Unicode 字符。">
                  评论公开显示 · 最多 600 字
                </small>
                <button type="submit" disabled={posting} className="btn primary cut">
                  <Send size={15} />
                  {posting ? '发表中…' : '发表评论'}
                </button>
              </div>
            </fieldset>
            {message && <p role="alert">{message}</p>}
          </form>
          <ol>
            {data.map((reply) => (
              <li key={reply.id}>
                <strong>{plain(reply.nickname)}</strong>
                <time dateTime={reply.created_at}>{siteDateTime(reply.created_at)}</time>
                <p>{plain(reply.content)}</p>
              </li>
            ))}
          </ol>
        </>
      )}
    </section>
  )
}
