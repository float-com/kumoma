import { projects, kinds, flagship, fullstack, type Project } from '../config/projects.ts'
import { resume, type Resume } from '../config/resume.ts'
import { resumePdf } from './resume.ts'
import { isDemo, isPersonal } from '../config/mode.ts'
import type { Asset } from '../config/assets'

export type Snapshot<T> = T & {
  configured: boolean
  updated_at: string | null
}
export type WorkItem = Pick<
  Project,
  'slug' | 'name' | 'subtitle' | 'summary' | 'cover' | 'screenshots' | 'tags' | 'highlights' | 'review'
> & {
  id?: string | null
  kind: string
  kind_label: string
  frontend: string[]
  backend: string[]
  version: string
  engine: string
  url: string
  source_url: string
  download: string
  video_url: string
  bilibili_bvid: string
  demo_credentials: NonNullable<Project['demoCredentials']> | null
}
export type WorksData = {
  items: WorkItem[]
  featured_slug: string
  secondary_slug: string
  hidden_static_slugs: string[]
}
export type ListedWork = WorkItem & { href: string; playable?: Project }
export type AssetItem = Omit<Asset, 'category' | 'file'> & {
  category: string
  file: string
}
export type AssetsData = { items: AssetItem[]; hidden_static_ids: string[] }
export type ResumeData = Pick<Resume, 'name' | 'headline' | 'intro' | 'meta' | 'education' | 'timeline'> & {
  sample: false
  pdf_url: string
  awards: (Omit<Resume['awards'][number], 'emblem'> & {
    emblem?: Resume['awards'][number]['emblem'] | null
    certificate_image?: string | null
  })[]
  skill_groups: Resume['skillGroups']
  experiences: (Omit<Resume['experiences'][number], 'projectSlug' | 'demoUrl' | 'sourceUrl'> & {
    project_slug?: string | null
    demo_url?: string | null
    source_url?: string | null
  })[]
}

export function defaultResume(): ResumeData {
  const { pdfUrl, skillGroups, experiences, ...base } = resume
  return structuredClone({
    ...base,
    sample: false as const,
    pdf_url: pdfUrl,
    skill_groups: skillGroups,
    experiences: experiences.map(({ projectSlug, demoUrl, sourceUrl, ...entry }) => ({
      ...entry,
      project_slug: projectSlug || '',
      demo_url: demoUrl || '',
      source_url: sourceUrl || '',
    })),
  })
}

export const workKinds: Record<string, string> = {
  ...kinds,
  ai: 'AI 应用',
  skill: '智能体技能',
  backend: '后端服务',
  custom: '自定义',
}
export const workCategory = (item: WorkItem) => item.kind_label || workKinds[item.kind] || '作品'
export const workTitle = (item: WorkItem) =>
  item.kind === 'game' && item.subtitle && item.name !== item.subtitle
    ? item.name + ' · ' + item.subtitle
    : item.name
export const workUrl = (slug: string) => '/works/view/?slug=' + encodeURIComponent(slug)

function staticWork(p: Project): ListedWork {
  return {
    slug: p.slug,
    kind: p.kind,
    kind_label: '',
    name: p.name,
    subtitle: p.subtitle,
    summary: p.summary,
    cover: p.cover,
    screenshots: p.screenshots,
    tags: p.tags,
    highlights: p.highlights,
    review: p.review,
    version: p.version || '',
    engine: p.engine || '',
    frontend: p.frontend || [],
    backend: p.backend || [],
    url: p.url || '',
    source_url: p.sourceUrl || '',
    download: p.download || '',
    video_url: p.videoUrl || '',
    bilibili_bvid: p.bilibiliBvid || '',
    demo_credentials: p.demoCredentials || null,
    href: '/works/' + p.slug + '/',
    playable: p.play ? p : undefined,
  }
}

// 隐藏名单只针对模板。站长可以用同名在线条目接管旧位置。
export function mergeWorks(data?: WorksData): ListedWork[] {
  const items = data?.items ?? []
  const shadowed = new Set([...(data?.hidden_static_slugs ?? []), ...items.map((w) => w.slug)])
  return [
    ...items.map((item) => ({ ...item, href: workUrl(item.slug) })),
    ...(isDemo ? projects.filter((p) => !shadowed.has(p.slug)).map(staticWork) : []),
  ]
}

export function mergeAssets(data: AssetsData | undefined, defaults: readonly Asset[]): AssetItem[] {
  const items = data?.items ?? []
  if (isPersonal) return [...items]
  const shadowed = new Set([...(data?.hidden_static_ids ?? []), ...items.map((a) => a.id)])
  return [...items, ...defaults.filter((a) => !shadowed.has(a.id)).map((a) => ({ ...a, file: a.file || '' }))]
}

export function homeWorks(data?: WorksData, all = mergeWorks(data)) {
  const find = (slug?: string) => all.find((w) => w.slug === slug)
  const pinned = find(data?.secondary_slug)
  const main = find(data?.featured_slug) ?? (isDemo ? find(flagship?.slug) : undefined)
    ?? all.find((w) => w !== pinned) ?? all[0]
  const rest = all.filter((w) => w.slug !== main?.slug)
  const secondary = rest.find((w) => w === pinned)
    ?? (isDemo ? rest.find((w) => w.slug === fullstack?.slug) : undefined) ?? rest[0]
  return { main, secondary }
}

export function resumeTools(pdf?: string, staticFile = resume.pdfUrl) {
  if (isPersonal) return { download: pdf?.trim() || '', print: '打印简历', sample: false }
  const download = pdf?.trim() || resumePdf(staticFile)
  return { download: download || '/files/resume.pdf', print: '打印简历', sample: !download }
}
export function certificateImage(award: ResumeData['awards'][number]) {
  return award.certificate_image || undefined
}
