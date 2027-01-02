export const presets = { paper: '暖茶宣纸', night: '典藏书笺', hud: '机能简报', journal: '手账便签' }
export type Preset = keyof typeof presets
export type Health = {
  status: string
  uptimeSeconds: number
  memoryMb: number | null
  postCount: number
  guestbookCount: number
}
export interface Article {
  title: string
  slug: string
  category: string
  summary: string
  tags: string[]
  content_md: string
  style_preset: Preset
  series: string | null
  series_order: number | null
  related_projects: string[]
  cover: string | null
  migrated_from: string | null
  original_url: string | null
  status: 'draft' | 'published' | 'private'
  columns?: string[]
  source_platform?: string | null
  source_id?: string | null
}
export interface PublishedPost extends Article {
  id: number
  likes: number
  liked?: boolean
  created_at: string
  published_at?: string | null
  updated_at: string
  is_static: boolean
}
export type PostSummary = Omit<PublishedPost, 'is_static' | 'content_md'> & { word_count: number }
export type EditorEntry = Pick<
  PublishedPost,
  'slug' | 'title' | 'status' | 'updated_at' | 'id' | 'style_preset' | 'columns' | 'published_at'
> &
  Partial<Pick<Article, 'category' | 'source_platform' | 'source_id' | 'tags' | 'summary'>> & {
    has_source: boolean
  }
export type OnlineNote = {
  id: number
  tag: string
  mood: string
  content: string
  image: string | null
  link: string | null
  created_at: string
}
export type GuestMessage = { id: number; nickname: string; content: string; created_at: string }
export type Reply = GuestMessage & { post_slug: string; title?: string }
export type GuestPaper = GuestMessage & {
  mood: string
  is_pinned: boolean
  paper_style: 'amber' | 'cream' | 'sage'
}
export type Media = {
  id: number
  deleting?: boolean
  url: string
  filename: string
  mime_type: string
  size_bytes: number
  created_at: string
}

export type UploadResult = Media & { original_size_bytes: number; saved_percent: number }
export type SiteNow = {
  updated_at?: string
  focus: string
  progress: number
  game: string
  gameProgress: number
  anime: string
  stars: number
}
export type Popular = { path: string | null; title: string; views: number; archived?: boolean }
export type DailyVisits = { day: string; views: number }
export type Stats = {
  total_views: number
  daily: DailyVisits[]
  daily_30: DailyVisits[]
  top_posts: Popular[]
  top_works: Popular[]
  overview: {
    today_views: number
    yesterday_views: number
    week_views: number
    prev_week_views: number
    published_posts: number
    private_posts: number
    draft_posts: number
    total_likes: number
    total_comments: number
    total_guestbook: number
    total_notes: number
    media_count: number
    media_bytes: number
  }
  recent_activity: {
    kind: 'comment' | 'guestbook'
    id: number
    nickname: string
    preview: string
    target: string
    created_at: string
  }[]
  generated_at: string
}

export class ApiError extends Error {
  readonly status: number
  readonly data?: unknown
  readonly retryAfter?: string | null
  get code() {
    return (this.data as { code?: string } | undefined)?.code
  }
  constructor(message: string, status: number, data?: unknown, retryAfter?: string | null) {
    super(message)
    this.status = status
    this.data = data
    this.retryAfter = retryAfter
  }
}

export function errorText(error: unknown) {
  return error instanceof ApiError ? error.message : '暂时无法连接云隙后端，请稍后重试。'
}

// 写入已完成但回包丢失时，直接重试可能产生第二份公开内容。
export function submissionError(error: unknown) {
  if (error instanceof ApiError && error.status >= 400 && error.status < 500) return error.message
  return '网络中断，无法确认刚才是否已提交成功。请先刷新确认后再决定是否重发。'
}

// 留言只还原服务端编码的三个字符，由 React 作为纯文本输出。
export function plain(text: string) {
  return text.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&')
}
type Options = {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  body?: object
  token?: string
  deleteToken?: string
  signal?: AbortSignal
  timeout?: number
  zip?: boolean
  silent?: boolean
  responseHeaders?: (headers: Headers) => void
}

// 匿名读者只在文章详情和点赞请求上使用独立随机标识，避免共享网络串赞。
let temporaryVisitor = ''
function likeVisitor() {
  const key = 'kumoma-like-visitor'
  try {
    const id = localStorage.getItem(key)
    if (id && /^[a-f0-9]{32}$/.test(id)) return id
  } catch {
    /* 禁用持久存储时，本页仍能切换点赞。 */
  }
  temporaryVisitor ||= Array.from(crypto.getRandomValues(new Uint8Array(16)), (v) =>
    v.toString(16).padStart(2, '0'),
  ).join('')
  try {
    localStorage.setItem(key, temporaryVisitor)
  } catch {
    /* 仅保存在当前文档。 */
  }
  return temporaryVisitor
}

export async function api<T>(
  path: string,
  {
    method = 'GET',
    body,
    token,
    deleteToken,
    signal,
    timeout = 8000,
    zip = false,
    silent,
    responseHeaders,
  }: Options = {},
): Promise<T> {
  const controller = new AbortController()
  const abort = () => controller.abort()
  if (signal?.aborted) abort()
  signal?.addEventListener('abort', abort, { once: true })
  const headers = new Headers({ Accept: zip ? 'application/zip' : 'application/json' })
  if (/^\/api\/posts\/[^/?#]+(?:\/like)?$/.test(path)) headers.set('X-Like-Visitor', likeVisitor())
  if (deleteToken) {
    if (method !== 'DELETE' || !/^\/api\/(?:guestbook|posts\/[^/?#]+\/comments)\/\d+$/.test(path))
      throw new Error('撤回凭证范围无效')
    headers.set('X-Delete-Token', deleteToken)
  }
  if (token) {
    if (!path.startsWith('/api/studio/') && path !== '/api/auth/me') throw new Error('工坊验证范围无效')
    headers.set('Authorization', 'Bearer ' + token)
  }
  if (body instanceof Blob) headers.set('Content-Type', body.type)
  else if (body && !(body instanceof FormData)) headers.set('Content-Type', 'application/json')
  const timer = setTimeout(abort, timeout)
  try {
    const response = await fetch(path, {
      headers,
      method,
      body: body instanceof FormData || body instanceof Blob ? body : body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
      redirect: 'error',
      signal: controller.signal,
    })
    if (response.ok) responseHeaders?.(response.headers)
    if (response.status === 204) return undefined as T
    if (zip && response.ok && response.headers.get('content-type')?.startsWith('application/zip')) {
      const filename = response.headers.get('content-disposition')?.match(/kumoma-backup-\d{8}\.zip/)?.[0]
      return { blob: await response.blob(), filename: filename || 'kumoma-backup.zip' } as T
    }
    let data = null
    if (response.headers.get('content-type')?.includes('application/json')) {
      try {
        data = await response.json()
      } catch (error) {
        if (controller.signal.aborted) throw error
        // 代理可能声明为 JSON 却返回错误页。保留 HTTP 状态，走统一错误和鉴权处理。
      }
    }
    if (!response.ok || data === null || zip) {
      if (response.status === 401 && token && !silent && !signal?.aborted)
        document.dispatchEvent(new CustomEvent('kumoma:auth-expired', { detail: { token } }))
      const detail = data?.detail
      const structured = detail && typeof detail === 'object' ? detail : undefined
      const message = typeof detail === 'string' ? detail : structured?.message
      throw new ApiError(
        typeof message === 'string'
          ? message
          : response.status === 413
            ? '请求过大，请缩小图片后重试。'
            : '暂时无法连接云隙后端，请稍后重试。',
        response.status,
        structured,
        response.headers.get('Retry-After'),
      )
    }
    return data as T
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', abort)
  }
}

const imageTypes: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
}

export async function upload(file: File, token: string, signal?: AbortSignal) {
  if (!file.size) throw new ApiError('不能上传空文件。', 400)
  if (file.size > 8 * 1024 * 1024) throw new ApiError('单张图片不能超过 8 MB。', 413)
  const ext = file.name.match(/\.([a-z0-9]+)$/i)?.[1].toLowerCase() ?? ''
  const mime = imageTypes[ext]
  if (!Object.hasOwn(imageTypes, ext) || (file.type && file.type.split(';')[0].trim().toLowerCase() !== mime))
    throw new ApiError('请选择 PNG、JPEG、WebP 或 GIF 图片。', 415)
  const body = new FormData()
  if (file.type === mime) body.append('file', file)
  else body.append('file', file.slice(0, file.size, mime), file.name)
  return api<UploadResult>('/api/studio/upload', { token, method: 'POST', body, signal, timeout: 60000 })
}

export function uploadSummary(images: UploadResult[]) {
  const original = images.reduce((n, i) => n + i.original_size_bytes, 0)
  const stored = images.reduce((n, i) => n + i.size_bytes, 0)
  const percent =
    images.length === 1
      ? images[0].saved_percent
      : Math.max(0, Math.round((1 - stored / original) * 1000) / 10)
  const webp = images.filter((i) => i.mime_type === 'image/webp').length
  const format = webp ? (images.length === 1 ? 'WebP · ' : webp + ' 张 WebP · ') : ''
  return format + '节省 ' + percent + '% 流量'
}
