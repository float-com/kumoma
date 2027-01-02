import { api, ApiError, upload, type Media } from '../../lib/api.ts'

const MiB = 1024 * 1024
export const localVideoLimit =
  '本地存储模式单视频上限 10 MB，切换腾讯云 COS 后支持最高 30 MB 浏览器直传，长视频建议使用 B 站 BV 号'
const imageTypes = 'image/png,image/jpeg,image/webp,image/gif'
export const accept = {
  image: imageTypes,
  original: imageTypes,
  audio: '.mp3,.m4a,.wav,.ogg',
  video: 'video/mp4,video/webm',
  pdf: 'application/pdf',
}
export type UploadKind = keyof typeof accept
const types: Record<Exclude<UploadKind, 'image'>, Record<string, string[]>> = {
  pdf: { pdf: ['application/pdf'] },
  original: {
    png: ['image/png'],
    jpg: ['image/jpeg'],
    jpeg: ['image/jpeg'],
    webp: ['image/webp'],
    gif: ['image/gif'],
  },
  video: { mp4: ['video/mp4'], webm: ['video/webm'] },
  audio: {
    mp3: ['audio/mpeg', 'audio/mp3'],
    wav: ['audio/wav', 'audio/x-wav', 'audio/wave'],
    m4a: ['audio/mp4', 'audio/x-m4a', 'audio/m4a'],
    ogg: ['audio/ogg', 'application/ogg'],
  },
}
type SignedVideo = {
  mode: 'cos'
  upload_url: string
  expires_in: number
  confirm_expires_in?: number
  key: string
  content_type: string
  headers: { 'Content-Type': string; 'x-cos-forbid-overwrite': 'true' }
}
type Progress = (percent: number) => void

// COS 只接收签发的 PUT 和原始文件。浏览器自动填写 Content-Length，工坊令牌仅用于同源接口。
function putVideo(target: SignedVideo, file: File, signal: AbortSignal, progress: Progress) {
  const url = new URL(target.upload_url)
  if (url.protocol !== 'https:' || url.username || url.password || url.origin === location.origin)
    throw new ApiError('视频直传地址无效，请重试。', 400)
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted()
    const xhr = new XMLHttpRequest()
    xhr.open('PUT', target.upload_url)
    xhr.setRequestHeader('Content-Type', target.headers['Content-Type'])
    xhr.setRequestHeader('x-cos-forbid-overwrite', target.headers['x-cos-forbid-overwrite'])
    xhr.timeout = 300_000
    const cancel = () => xhr.abort()
    signal.addEventListener('abort', cancel, { once: true })
    xhr.onloadend = () => signal.removeEventListener('abort', cancel)
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total)
        progress(Math.min(100, Math.floor((event.loaded / event.total) * 100)))
    }
    xhr.onload = () => {
      if (xhr.status < 200 || xhr.status >= 300) {
        reject(new ApiError('视频直传失败，请重新选择文件。', xhr.status))
        return
      }
      progress(100)
      resolve()
    }
    xhr.onabort = () => reject(new DOMException('上传已取消', 'AbortError'))
    xhr.onerror = xhr.ontimeout = () => reject(new ApiError('视频上传中断，请检查网络和存储桶跨域配置。', 503))
    xhr.send(file)
  })
}

// 只保留当前作品的短期确认参数。签名 PUT 地址、原文件及工坊令牌不进入重试状态。
export type VideoTicket = { key: string; filename: string; content_type: string; expiresAt: number }
export type RememberTicket = (ticket?: VideoTicket) => void

function waitToConfirm(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted()
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', cancel)
      resolve()
    }, ms)
    function cancel() {
      clearTimeout(timer)
      reject(signal.reason)
    }
    signal.addEventListener('abort', cancel, { once: true })
  })
}

export async function confirmVideo(
  ticket: VideoTicket, token: string, signal: AbortSignal, remember?: RememberTicket,
) {
  const { key, filename, content_type, expiresAt } = ticket
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted()
    if (Date.now() >= expiresAt) {
      remember?.()
      throw new ApiError('确认凭据已过期，请先核对图床记录，再决定是否重新上传。', 400)
    }
    try {
      const media = await api<Media>('/api/studio/media/complete', {
        method: 'POST', token, signal, body: { key, filename, content_type }, timeout: 30000,
      })
      signal.throwIfAborted()
      remember?.()
      return media
    } catch (err) {
      signal.throwIfAborted()
      const status = err instanceof ApiError ? err.status : 0
      const retry = err instanceof ApiError ? err.retryAfter : null
      // 只有带 Retry-After 的 503 仍持有对象。登记失败且已清理的 503 不能再次确认。
      const transient = status === 502 || (status === 503 && !!retry)
      if (!transient && (status === 503 || [400, 404, 409, 415, 422].includes(status))) {
        remember?.()
        throw err
      }
      const delay = Math.max(2 ** attempt, Number(retry) || 0) * 1000
      if (!transient || attempt >= 2 || delay > 10000 || Date.now() + delay >= expiresAt)
        throw new ApiError('视频已上传，确认尚未完成。请在当前作品中重试确认，无需重新上传。', status)
      await waitToConfirm(delay, signal)
    }
  }
}

export async function uploadManaged(
  kind: UploadKind,
  file: File,
  token: string,
  signal: AbortSignal,
  progress: Progress,
  remember?: RememberTicket,
) {
  if (!file.size) throw new ApiError('不能上传空文件。', 400)
  if (kind === 'image') return upload(file, token, signal)
  const ext = file.name.match(/\.([a-z0-9]+)$/i)?.[1].toLowerCase() ?? ''
  const allowed = Object.hasOwn(types[kind], ext) && types[kind][ext]
  if (!allowed || (file.type && !allowed.includes(file.type)))
    throw new ApiError('文件格式或扩展名不匹配。', 415)
  const content_type = allowed[0]
  const filename = file.name
  const limit = kind === 'video' ? 30 : 10
  if (file.size > limit * MiB) throw new ApiError('文件不能超过 ' + limit + ' MB。', 413)
  if (kind === 'video') {
    const head = new Uint8Array(await file.slice(0, 12).arrayBuffer())
    const valid =
      ext === 'mp4'
        ? String.fromCharCode(...head.slice(4, 8)) === 'ftyp'
        : [0x1a, 0x45, 0xdf, 0xa3].every((byte, index) => byte === head[index])
    if (!valid) throw new ApiError('视频文件头不匹配，请选择有效的 MP4 或 WebM 文件。', 415)
    const started = Date.now()
    const signed = await api<SignedVideo | { mode: 'local'; max_bytes: number }>('/api/studio/media/presign', {
      method: 'POST',
      token,
      signal,
      body: { filename, content_type, size_bytes: file.size },
    })
    if (signed.mode === 'cos') {
      if (!signed.key || signed.content_type !== content_type ||
          signed.headers?.['Content-Type'] !== content_type || signed.headers['x-cos-forbid-overwrite'] !== 'true')
        throw new ApiError('视频签发信息不完整。', 400)
      await putVideo(signed, file, signal, progress)
      signal.throwIfAborted()
      const seconds = signed.confirm_expires_in ?? signed.expires_in ?? 300
      const ticket = { key: signed.key, filename, content_type, expiresAt: started + seconds * 1000 }
      remember?.(ticket)
      return confirmVideo(ticket, token, signal, remember)
    }
    if (signed.mode !== 'local' || file.size > Math.min(signed.max_bytes, 10 * MiB))
      throw new ApiError(localVideoLimit, 413)
  }
  // 直接提交二进制内容，避免 10 MiB 边界上的文件因 multipart 封装额外字节被拒。
  const params = new URLSearchParams({ kind: kind === 'original' ? 'image' : kind, filename })
  return api<Media>('/api/studio/upload/file?' + params, {
    method: 'POST',
    token,
    signal,
    timeout: 120000,
    body: file.type === content_type ? file : file.slice(0, file.size, content_type),
  })
}

export function fileSize(bytes: number) {
  return bytes >= MiB ? (bytes / MiB).toFixed(2) + ' MB' : Math.max(1, Math.round(bytes / 1024)) + ' KB'
}
