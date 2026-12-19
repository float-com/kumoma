import { ArrowUpRight, Clock3 } from 'lucide-react'
import type { postInfo } from '../../lib/blog'
export type Post = ReturnType<typeof postInfo>
export default function PostList({ posts }: { posts: Post[] }) {
  return (
    <div className="post-list">
      {posts.map((post, i) => (
        <a key={post.href} href={post.href}>
          <span className="number">{String(i + 1).padStart(2, '0')}</span>
          <span className="chip foil">{post.category}</span>
          <strong>{post.title}</strong>
          <time>{post.date}</time>
          <span className="duration">
            <Clock3 size={14} />
            {post.minutes} min
          </span>
          <ArrowUpRight size={18} />
        </a>
      ))}
    </div>
  )
}
