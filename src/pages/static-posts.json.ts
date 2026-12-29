import { staticSlug } from '../lib/articles'
import { posts, staticColumns } from '../lib/blog'

export async function GET() {
  const seen = new Set<string>()
  const registry = (await posts()).map(({ id, data, filePath }) => ({
    slug: staticSlug(id, filePath ?? 'static-posts.json', seen),
    title: data.title,
    summary: data.summary,
    category: data.category,
    columns: staticColumns(data),
    tags: data.tags,
    date: data.pubDate.toISOString(),
  }))
  return Response.json(registry)
}
