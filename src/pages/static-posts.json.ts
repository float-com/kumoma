import { posts } from '../lib/blog'

export async function GET() {
  const registry = (await posts()).map(({ id, data }) => ({
    slug: id,
    title: data.title,
    date: data.pubDate.toISOString(),
  }))
  return Response.json(registry)
}
