import { posts } from '../lib/blog'

export async function GET() {
  const registry = (await posts()).map(({ id, data }) => ({
    slug: id,
    title: data.title,
    summary: data.summary,
    category: data.category,
    tags: data.tags,
    date: data.pubDate.toISOString(),
  }))
  return Response.json(registry)
}
