import { useEffect } from 'react'
import { useRemote } from '../../lib/remote'
import { isPersonal } from '../../config/mode'
import RemoteNotice from '../layout/RemoteNotice'
import type { PostSummary } from '../../lib/api'
import type { Listing } from '../../lib/articles'
import { publicJournal, shareLatestPost } from '../../lib/latestPost'
import PostList from './PostList'

export default function JournalList({ posts, project }: { posts: Listing[]; project?: string }) {
  const remote = useRemote<PostSummary[]>('/api/posts')
  const { data } = remote
  // 档案柜、Kumo 和作品手记共享按首发时间排序的列表。
  const all = publicJournal(posts, data)
  const [latest] = all
  useEffect(() => {
    if (project) return
    if (latest && data) return shareLatestPost({ title: latest.title, href: latest.href })
    if (isPersonal)
      return shareLatestPost({ state: remote.loading ? 'loading' : remote.error ? 'offline' : 'empty' })
  }, [project, data, latest?.title, latest?.href, remote.loading, remote.error])

  if (isPersonal && !project && !all.length)
    return <RemoteNotice remote={remote} label="博客档案">第一篇文章还在写作中。</RemoteNotice>
  if (!project) return <PostList posts={all.slice(0, 3)} />
  const related = all.filter((p) => p.relatedProjects.includes(project))
  if (!related.length) return null
  return (
    <section className="panel development-log">
      <div className="code-label">
        <b>DEV</b>
        <span>//</span> JOURNAL
      </div>
      <h2>相关开发手记 / 技术复盘</h2>
      <PostList posts={related} />
    </section>
  )
}
