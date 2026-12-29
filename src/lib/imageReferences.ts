import { normalizeArticleUrl } from './articles.ts'

// 在新文档中只能直接加载站内根路径和合法的 HTTP(S) 地址。
// file 和 blob 都依赖原机器/原页面，仅作待补传提示。
export function imageReference(value: string) {
  const source = value.trim()
  const probe = source.replace(/[\u0000-\u0020\u007f]/g, '')
  const drive = /^[a-z]:[\\/]/i.test(source)
  const scheme = /^[a-z][\w+.-]*:/i.test(probe)
  if (!source || (!drive && scheme && !/^(?:https?|blob|file):/i.test(probe)))
    return { reason: 'unsafe' as const, url: null, summary: '' }
  const url = normalizeArticleUrl(source)
  const path = source.split(/[?#]/, 1)[0]
  const personal = drive || /^(?:file:|blob:|\\\\|\/Users\/|\/home\/)/i.test(path)
  const label = personal || path.includes('@') ? '…/' + path.split(/[\\/]/).at(-1) : path
  const chars = Array.from(label.replace(/[\u0000-\u001f\u007f]/g, ''))
  const summary =
    chars.length > 80 ? chars.slice(0, 38).join('') + '…' + chars.slice(-38).join('') : chars.join('')
  return url ? { reason: null, url, summary } : { reason: 'local' as const, url: null, summary }
}

// 普通 Markdown 交给 marked。仅补齐没有尖括号且目录含空格的图片，
// 不在整篇源码上替换，以免改写代码示例、转义字符或合法的图片标题。
export function spacedImage(src: string) {
  if (!src.startsWith('![')) return
  const match = /^!\[((?:\\.|[^\]\\\n])*)\]\(((?:[^()\n]|\([^()\n]*\))*)\)/.exec(src.slice(0, 4096))
  if (!match) return
  const href = match[2].trim()
  if (href.startsWith('<') || !/\s/.test(href) || /\s+(?:"[^"]*"|'[^']*'|\([^)]*\))$/.test(href)) return
  const text = match[1].replace(/\\([\[\]\\])/g, '$1')
  return {
    type: 'image',
    raw: match[0],
    href,
    text,
    title: null,
    tokens: [{ type: 'text', raw: text, text }],
  }
}
