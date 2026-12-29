import { ArrowUpRight, Clock3 } from 'lucide-react'
import type { Listing } from '../../lib/articles'
import { presets } from '../../lib/api'
export type Post = Listing
export default function PostList({ posts }: { posts: Post[] }) {
  return (
    <div className="post-list" data-all-paper={posts.every((p) => (p.preset ?? 'paper') === 'paper')}>
      {posts.map((post, i) => (
        <a key={post.href} href={post.href}>
          <span className="number">{String(i + 1).padStart(2, '0')}</span>
          <span className="chip foil">{post.category}</span>
          <strong>
            {post.title}
            <small className="preset-label" data-style={post.preset ?? 'paper'}>
              {presets[post.preset ?? 'paper']}
            </small>
          </strong>
          <time>{post.date}</time>
          <span className="duration">
            <Clock3 size={14} />
            {post.minutes ? post.minutes + ' min' : '仅自己'}
          </span>
          <ArrowUpRight size={18} />
        </a>
      ))}
    </div>
  )
}
