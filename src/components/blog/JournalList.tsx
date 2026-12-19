import { useRemote } from '../../lib/remote'
import type { PostSummary } from '../../lib/api'
import { mergePosts, type Listing } from '../../lib/articles'
import PostList from './PostList'

export default function JournalList({ posts, project }: { posts: Listing[]; project?: string }) {
  const { data } = useRemote<PostSummary[]>('/api/posts')
  const all = mergePosts(posts, data)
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
