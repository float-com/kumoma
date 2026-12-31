import { assets } from '../config/assets'
import { isPersonal } from '../config/mode'
import { projects, projectTitle } from '../config/projects'
import { posts } from '../lib/blog'
import { navigationEntries, type SearchItem } from '../lib/searchIndex'

export async function GET() {
  if (isPersonal) return Response.json(navigationEntries)
  const entries: SearchItem[] = [
    ...projects.map((p) => ({
      title: projectTitle(p),
      type: '作品',
      href: `/works/${p.slug}/`,
      keywords: [p.subtitle, p.summary, ...p.tags].join(' '),
    })),
    ...(await posts()).map(({ id, data }) => ({
      title: data.title,
      type: '博客',
      href: `/blog/${id}/`,
      keywords: [data.category, data.series, data.summary, ...data.tags].join(' '),
    })),
    ...assets.map((a) => ({ title: a.name, type: '素材', href: `/assets/#${a.id}`, keywords: a.category })),
    ...navigationEntries,
  ]
  return Response.json(entries)
}
