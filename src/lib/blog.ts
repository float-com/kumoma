import { getCollection, type CollectionEntry } from 'astro:content'

export async function posts() {
  return (await getCollection('blog', ({ data }) => !data.draft)).sort(
    (a, b) => b.data.pubDate.getTime() - a.data.pubDate.getTime(),
  )
}

export function postInfo(post: CollectionEntry<'blog'>) {
  const words = post.body?.match(/[\p{Script=Han}]|[a-zA-Z0-9_]+/gu)?.length ?? 0
  return {
    title: post.data.title,
    summary: post.data.summary,
    tags: post.data.tags,
    date: post.data.pubDate.toISOString().slice(0, 10),
    category: post.data.category,
    series: post.data.series,
    href: `/blog/${post.id}/`,
    words,
    minutes: Math.max(1, Math.ceil(words / 350)),
  }
}
