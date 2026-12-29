import type { Article } from './api'

export const blankArticle: Article = {
  title: '',
  slug: '',
  category: '随笔',
  columns: [],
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
  source_platform: null,
  source_id: null,
}
export const statusLabels = {
  draft: '草稿',
  published: '已发布',
  private: '仅自己可见',
} satisfies Record<Article['status'], string>

// 兼容只有主分类的旧记录。空专栏配合“未分类”表示无专栏归档。
export function articleColumns(columns: string[] | undefined, category: string) {
  const items = [...new Set(columns?.map((item) => item.trim()).filter(Boolean))]
  if (items.length) return items
  const fallback = category.trim()
  return fallback && fallback !== '未分类' ? [fallback] : []
}

export function columnsError(columns: string[]) {
  return columns.length > 8 || columns.some((item) => Array.from(item).length > 32)
    ? '最多填写 8 个专栏，每个专栏不超过 32 字。'
    : ''
}
export type Snapshot = {
  version: 1
  instanceId?: string
  revision?: number
  savedAt: number
  baseUpdatedAt: string | null
  draft: Article
  tags: string
}
const snapshotPlan = { target: 'snapshot', delay: 1500 } as const
const draftPlan = { target: 'server', delay: 3000 } as const

// 标题暂时清空、超长或 Slug 不合法时仍保护正文，不向服务端提交无效稿件。
export function autosavePlan(record: Pick<Article, 'slug' | 'status'> | null, valid: boolean) {
  return record?.slug && record.status === 'draft' && valid ? draftPlan : snapshotPlan
}

const prefix = 'kumoma-studio-snapshot:'
const activePrefix = 'kumoma-studio-active:'
const heartbeat = 15_000
export const snapshotTTL = 7 * 24 * 60 * 60 * 1000
export const snapshotKey = (original: string, instanceId?: string) =>
  prefix + (original || '__new__') + (instanceId ? ':' + instanceId : '')

export type Recovery = Snapshot & { original: string }

// 即便标签页由复制生成（sessionStorage 也被复制），每次打开文稿都取得新的写入槽。
export function newDraftId() {
  return Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) => n.toString(16).padStart(8, '0')).join(
    '',
  )
}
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
    fields.some((key) => key !== 'tags' && JSON.stringify(snap.draft[key]) !== JSON.stringify(draft[key])) ||
    JSON.stringify(parseTags(snap.tags)) !== JSON.stringify(parseTags(tags))
  )
}

function storage(): Storage | undefined {
  try {
    return window.localStorage
  } catch {
    return undefined
  }
}

// 活跃标记只记录时间，不复制正文。异常退出的标记在三次心跳后失效。
export function snapshotActive(instanceId?: string, store = storage(), now = Date.now()) {
  if (!store || !instanceId) return false
  try {
    const stamp = Number(store.getItem(activePrefix + instanceId))
    return stamp > 0 && Math.abs(now - stamp) < 3 * heartbeat
  } catch {
    // 无法核实时不接管其他窗口的副本。
    return true
  }
}

export function trackSnapshot(instanceId: string) {
  const key = activePrefix + instanceId
  const renew = () => {
    try {
      storage()?.setItem(key, String(Date.now()))
    } catch {
      // 配额不足时优先保留稿件，后续心跳重试。
    }
  }
  renew()
  const timer = window.setInterval(renew, heartbeat)
  return () => {
    window.clearInterval(timer)
    try {
      storage()?.removeItem(key)
    } catch {
      // 仍会按时间失效。
    }
  }
}

function valid(value: Snapshot, now: number) {
  if (
    !value ||
    value.version !== 1 ||
    (value.instanceId !== undefined &&
      (typeof value.instanceId !== 'string' ||
        !/^[a-zA-Z0-9_-]+$/.test(value.instanceId) ||
        !Number.isSafeInteger(value.revision) ||
        value.revision! < 0)) ||
    !Number.isSafeInteger(value.savedAt) ||
    value.savedAt <= 0 ||
    now - value.savedAt >= snapshotTTL ||
    typeof value.tags !== 'string' ||
    (value.baseUpdatedAt !== null && typeof value.baseUpdatedAt !== 'string')
  )
    return false
  const d = value.draft
  const strings = (items: unknown) => Array.isArray(items) && items.every((item) => typeof item === 'string')
  return (
    !!d &&
    [d.title, d.slug, d.summary, d.category, d.content_md].every((s) => typeof s === 'string') &&
    [d.cover, d.series, d.original_url, d.migrated_from].every((s) => s === null || typeof s === 'string') &&
    (d.series_order === null || Number.isInteger(d.series_order)) &&
    ['draft', 'published', 'private'].includes(d.status) &&
    (d.columns === undefined || strings(d.columns)) &&
    [d.source_platform, d.source_id].every((s) => s == null || typeof s === 'string') &&
    ['paper', 'night', 'hud', 'journal'].includes(d.style_preset) &&
    strings(d.tags) &&
    strings(d.related_projects)
  )
}

// 旧版快照没有实例 ID。配额满时同内容的冗余槽可以原子改归属，
// 查找、更新、丢弃均按归属匹配。实例快照直接按专属键读写。
function legacySlot(store: Storage, original: string): string | undefined {
  const target = snapshotKey(original)
  let free = true
  for (let i = 0; i < store.length; i++) {
    const key = store.key(i)
    if (!key?.startsWith(prefix) || key.slice(prefix.length).includes(':')) continue
    try {
      const owner = JSON.parse(store.getItem(key) || 'null')?.legacyOwner
      if (typeof owner === 'string' ? owner === original : key === target) return key
      if (key === target) free = false
    } catch {
      /* 损坏项由统一清理流程处理。 */
    }
  }
  return free ? target : undefined
}

export function removeSnapshot(original: string, store = storage(), expected?: Snapshot) {
  if (!store) return
  try {
    const key = expected?.instanceId
      ? snapshotKey(original, expected.instanceId)
      : legacySlot(store, original)
    if (!key) return
    if (expected) {
      // 旧键可能被另一个标签更新。只删除当时看到的那一版。
      const raw = store.getItem(key)
      if (!raw) return
      const current: Snapshot = JSON.parse(raw)
      if (
        current.savedAt !== expected.savedAt ||
        current.revision !== expected.revision ||
        current.instanceId !== expected.instanceId ||
        current.tags !== expected.tags ||
        current.baseUpdatedAt !== expected.baseUpdatedAt ||
        snapshotDiffers(current, expected.draft, expected.tags)
      )
        return
    }
    store.removeItem(key)
  } catch {
    /* 私密模式下存储可能不可用。 */
  }
}

function readKey(store: Storage, key: string, now: number): Recovery | null {
  try {
    const raw = store.getItem(key)
    if (raw == null) return null
    let data
    try {
      data = JSON.parse(raw)
    } catch {
      /* 损坏的记录和过期快照一样处理。 */
    }
    const slug = key.slice(prefix.length).split(':')[0]
    if (valid(data, now) && key === snapshotKey(slug, data.instanceId)) {
      const { legacyOwner, ...item } = data
      const original =
        !item.instanceId && typeof legacyOwner === 'string' ? legacyOwner : slug === '__new__' ? '' : slug
      return { ...item, original, draft: editablePost(item.draft) }
    }
    if (store.getItem(key) === raw) store.removeItem(key)
  } catch {
    /* 禁用存储时仍允许在内存里编辑。 */
  }
  return null
}

// 兼容没有实例后缀的 v1 快照。先收集键，清理失效记录时不会漏掉相邻键。
export function listSnapshots(original?: string, store = storage(), now = Date.now()): Recovery[] {
  const items: Recovery[] = []
  if (!store) return items
  try {
    const keys = Array.from({ length: store.length }, (_, i) => store.key(i))
    for (const key of keys) {
      if (!key?.startsWith(prefix)) continue
      const snap = readKey(store, key, now)
      if (snap && (original === undefined || snap.original === original)) items.push(snap)
    }
  } catch {
    /* 私密模式下存储可能不可用。 */
  }
  return items.sort((a, b) => b.savedAt - a.savedAt)
}

export function readSnapshot(original: string, store = storage(), now = Date.now()): Snapshot | null {
  if (!store) return null
  const [saved] = listSnapshots(original, store, now)
  if (!saved) return null
  const { original: _, ...snapshot } = saved
  return snapshot
}

export function cleanSnapshots(store = storage(), now = Date.now()) {
  listSnapshots(undefined, store, now)
  if (!store) return
  try {
    for (let i = store.length - 1; i >= 0; i--) {
      const key = store.key(i)
      if (key?.startsWith(activePrefix) && !snapshotActive(key.slice(activePrefix.length), store, now))
        store.removeItem(key)
    }
  } catch {
    // 禁用本地存储时不影响进入写作台。
  }
}

function quotaError(error: unknown) {
  return !!error && typeof error === 'object' && 'name' in error && error.name === 'QuotaExceededError'
}

export function writeSnapshot(original: string, snapshot: Snapshot, store = storage()) {
  if (!store) return false
  const save = (key: string) => {
    const text =
      key === snapshotKey(original, snapshot.instanceId)
        ? JSON.stringify(snapshot)
        : JSON.stringify({ ...snapshot, legacyOwner: original })
    store.setItem(key, text)
    return true
  }
  try {
    const key = snapshot.instanceId ? snapshotKey(original, snapshot.instanceId) : legacySlot(store, original)
    if (!key) return false
    try {
      return save(key)
    } catch (error) {
      if (!quotaError(error)) return false
    }
    const items = listSnapshots(undefined, store)
    try {
      return save(key)
    } catch (error) {
      if (snapshot.instanceId || !quotaError(error)) return false
    }
    // 仅合并旧版中已有两份的相同副本。setItem 失败时旧值仍在，不能先删后写。
    const copies = items.filter(
      (item) =>
        !item.instanceId &&
        item.original !== original &&
        item.baseUpdatedAt === snapshot.baseUpdatedAt &&
        item.tags === snapshot.tags &&
        !snapshotDiffers(item, snapshot.draft, snapshot.tags),
    )
    if (copies.length < 2 || store.getItem(key) !== null) return false
    const oldest = copies[copies.length - 1]
    const slot = legacySlot(store, oldest.original)
    if (!slot) return false
    const current = readKey(store, slot, Date.now())
    if (
      current?.savedAt !== oldest.savedAt ||
      current.original !== oldest.original ||
      snapshotDiffers(current, snapshot.draft, snapshot.tags)
    )
      return false
    return save(slot)
  } catch {
    return false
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
