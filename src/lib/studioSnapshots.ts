import type { Article } from './api'

export const blankArticle: Article = {
  title: '',
  slug: '',
  category: '随笔',
  summary: '',
  tags: [],
  style_preset: 'paper',
  content_md: '',
  series: null,
  series_order: null,
  related_projects: [],
  cover: null,
  status: 'draft',
  migrated_from: null,
  original_url: null,
}
export type Snapshot = {
  version: 1
  savedAt: number
  baseUpdatedAt: string | null
  draft: Article
  tags: string
}
const snapshotPlan = { target: 'snapshot', delay: 1500 } as const
const draftPlan = { target: 'server', delay: 3000 } as const

// 只信任已加载的记录。新稿即使已填写 slug，也不能自动提交。
export function autosavePlan(record: Pick<Article, 'slug' | 'status'> | null, valid: boolean) {
  if (!record?.slug || record.status !== 'draft') return snapshotPlan
  return valid ? draftPlan : null
}

const prefix = 'kumoma-studio-snapshot:'
export const snapshotTTL = 7 * 24 * 60 * 60 * 1000
export const snapshotKey = (original: string) => prefix + (original || '__new__')
const fields = Object.keys(blankArticle) as (keyof Article)[]

// 仅复制可写字段，排除接口返回的时间戳、点赞数和其他管理信息。
export function editablePost(post: Article) {
  const draft = { ...blankArticle }
  function copy<K extends keyof Article>(key: K) {
    draft[key] = post[key]
  }
  fields.forEach(copy)
  return draft
}

export function parseTags(tags: string) {
  return [
    ...new Set(
      tags
        .split(/[,，、]/)
        .map((item) => item.trim())
        .filter(Boolean),
    ),
  ]
}

export function snapshotDiffers(snap: Snapshot, draft: Article, tags: string) {
  return (
    fields.some(
      (key) => key !== 'tags' && JSON.stringify(snap.draft[key]) !== JSON.stringify(draft[key]),
    ) || JSON.stringify(parseTags(snap.tags)) !== JSON.stringify(parseTags(tags))
  )
}

function storage(): Storage | undefined {
  try {
    return window.localStorage
  } catch {
    return undefined
  }
}

function valid(value: Snapshot, now: number) {
  if (
    !value ||
    value.version !== 1 ||
    !Number.isSafeInteger(value.savedAt) ||
    value.savedAt <= 0 ||
    now - value.savedAt >= snapshotTTL ||
    typeof value.tags !== 'string' ||
    (value.baseUpdatedAt !== null && typeof value.baseUpdatedAt !== 'string')
  )
    return false
  const d = value.draft
  const strings = (items: unknown) =>
    Array.isArray(items) && items.every((item) => typeof item === 'string')
  return (
    !!d &&
    [d.title, d.slug, d.summary, d.category, d.content_md].every((s) => typeof s === 'string') &&
    [d.cover, d.series, d.original_url, d.migrated_from].every(
      (s) => s === null || typeof s === 'string',
    ) &&
    (d.series_order === null || Number.isInteger(d.series_order)) &&
    ['draft', 'published'].includes(d.status) &&
    ['paper', 'night', 'hud', 'journal'].includes(d.style_preset) &&
    strings(d.tags) &&
    strings(d.related_projects)
  )
}

export function removeSnapshot(original: string, store = storage()) {
  try {
    store?.removeItem(snapshotKey(original))
  } catch {
    /* 私密模式下存储可能不可用。 */
  }
}

export function readSnapshot(original: string, store = storage(), now = Date.now()): Snapshot | null {
  try {
    const text = store?.getItem(snapshotKey(original))
    if (text == null) return null
    const data: Snapshot = JSON.parse(text)
    if (valid(data, now)) return { ...data, draft: editablePost(data.draft) }
  } catch {
    /* 损坏的记录和过期快照一样处理。 */
  }
  removeSnapshot(original, store)
  return null
}

// 先收集键再清理，避免删除时漏掉下一篇。只访问写作台自己的命名空间。
export function cleanSnapshots(store = storage(), now = Date.now(), except?: string) {
  let oldest: { original: string; time: number } | undefined
  if (!store) return
  try {
    const keys = Array.from({ length: store.length }, (_, i) => store.key(i))
    for (const key of keys) {
      if (!key?.startsWith(prefix)) continue
      const original = key.slice(prefix.length)
      const snap = readSnapshot(original, store, now)
      if (snap && key !== except && (!oldest || snap.savedAt < oldest.time))
        oldest = { original, time: snap.savedAt }
    }
  } catch {
    return
  }
  return oldest?.original
}

export function writeSnapshot(original: string, snapshot: Snapshot, store = storage()) {
  if (!store) return false
  const key = snapshotKey(original)
  const text = JSON.stringify(snapshot)
  try {
    store.setItem(key, text)
    return true
  } catch (error) {
    if (!error || typeof error !== 'object' || !('name' in error) || error.name !== 'QuotaExceededError')
      return false
    const oldest = cleanSnapshots(store, Date.now(), key)
    try {
      // 过期清理可能已腾出空间，仍不足才替换另一篇最旧的快照。
      store.setItem(key, text)
      return true
    } catch {
      if (!oldest) return false
    }
    try {
      store.removeItem(prefix + oldest)
      store.setItem(key, text)
      return true
    } catch {
      return false
    }
  }
}

// 以两端相同的行作为边界。概要展示变动范围，长文也无需构造二次方大小的差异矩阵。
export function changedLines(local: string, server: string) {
  const a = local.split('\n'),
    b = server.split('\n')
  let start = 0,
    endA = a.length,
    endB = b.length
  while (start < endA && start < endB && a[start] === b[start]) start++
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--
    endB--
  }
  return { first: start + 1, local: endA - start, server: endB - start }
}
