import { imageReferrerPolicy } from './mediaPolicy.ts'

type SavePicker = (options: {
  suggestedName: string
  types: { description: string; accept: { 'application/pdf': string[] } }[]
}) => Promise<FileSystemFileHandle>

export function resumeName(name: string) {
  const base = name.replace(/[\x00-\x1f\x7f\\/:*?"<>|]/g, '').trim()
  return (base || '云隙') + '-简历.pdf'
}

async function fetchPdf(url: string) {
  const abort = new AbortController()
  const timeout = setTimeout(() => abort.abort(), 30_000)
  try {
    const response = await fetch(url, {
      signal: abort.signal,
      cache: 'no-store',
      referrerPolicy: imageReferrerPolicy(url),
    })
    if (!response.ok) throw new Error('读取失败')
    const blob = await response.blob()
    if ((await blob.slice(0, 5).text()) !== '%PDF-') throw new Error('文件格式错误')
    return blob.type === 'application/pdf' ? blob : blob.slice(0, blob.size, 'application/pdf')
  } finally {
    clearTimeout(timeout)
  }
}

export async function saveResume(url: string, filename: string) {
  const browser = window as Window & { showSaveFilePicker?: SavePicker }
  let handle: FileSystemFileHandle | undefined
  if (browser.showSaveFilePicker) {
    try {
      // 必须在点击的用户激活期内打开系统面板。取消时不传输文件。
      handle = await browser.showSaveFilePicker({
        suggestedName: filename,
        types: [{ description: 'PDF 文档', accept: { 'application/pdf': ['.pdf'] } }],
      })
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return 'cancelled'
      // 嵌入窗口或浏览器策略可能拒绝打开选择器，继续走原生下载。
    }
  }
  const blob = await fetchPdf(url)
  if (handle) {
    const stream = await handle.createWritable()
    try {
      await stream.write(blob)
      await stream.close()
      return 'saved'
    } catch (err) {
      await stream.abort().catch(() => {})
      throw err
    }
  }
  const link = document.createElement('a')
  const href = URL.createObjectURL(blob)
  try {
    link.href = href
    link.download = filename
    document.body.append(link)
    link.click()
    return 'downloaded'
  } finally {
    link.remove()
    // 移动浏览器可能在下一任务中才读取下载内容。
    setTimeout(() => URL.revokeObjectURL(href), 5000)
  }
}
