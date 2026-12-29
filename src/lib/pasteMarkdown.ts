import { marked } from 'marked'
import { imageReference } from './imageReferences.ts'
import { mathLexer } from './mathTokens.ts'

export function localImages(text: string) {
  if (!text.includes('![')) return 0
  let count = 0
  const parser = mathLexer('paste-')
  marked.walkTokens(parser.lex(text), (token) => {
    if (token.type === 'image' && imageReference(token.href).reason === 'local') count++
  })
  return count
}

// 只从富文本提取图片，已有 Markdown 的纯文本由 CodeMirror 原样粘贴。
export function imageMarkdown(alt: string, src: string, editorBase?: string) {
  // Chrome 写入富文本剪贴板时可能用当前写作台地址补全 ./图片。
  // 只还原写作台目录，保留站内资源和来源网站的真实绝对网址。
  if (editorBase && src.startsWith(editorBase)) src = './' + src.slice(editorBase.length)
  const label = alt.replace(/[\r\n]+/g, ' ').replace(/[\\[\]<>]/g, '\\$&') || '配图'
  const ref = imageReference(src)
  const path = ref.reason === 'unsafe' ? '' : (ref.url ?? src.trim())
  const escaped = path.replace(/[\r\n<>"\u0000]/g, encodeURIComponent)
  const target = /[\s()]/.test(escaped) ? '<' + escaped + '>' : escaped
  return '![' + label + '](' + target + ')'
}

// 保留浏览器生成的完整纯文本（列表、代码缩进等）。优先按相邻段落定位，
// 两种剪贴板格式的文本对不上时把图附在文末，不用残缺的 HTML 覆盖原文。
export function interleaveImages(plain: string, parts: string[], images: string[]) {
  plain = plain.replace(/\r\n?/g, '\n')
  if (!plain.trim())
    return parts
      .map((part, i) => part + (images[i] || ''))
      .join('')
      .trim()
  let pos = 0
  const result: string[] = []
  const tail: string[] = []
  for (let i = 0; i < images.length; i++) {
    const before = parts[i].trim().split(/\n/).at(-1)!.trim()
    const after = parts[i + 1].trim().split(/\n/)[0].trim()
    const left = before ? plain.indexOf(before, pos) : pos
    const at = left >= 0 ? left + before.length : after ? plain.indexOf(after, pos) : -1
    if (at < 0) {
      tail.push(images[i])
      continue
    }
    const following = plain.slice(at, at + 2)
    const breakAfter = following.startsWith('\n\n') ? '' : following.startsWith('\n') ? '\n' : '\n\n'
    result.push(plain.slice(pos, at), '\n\n', images[i], breakAfter)
    pos = at
  }
  result.push(plain.slice(pos))
  if (tail.length) result.push('\n\n', tail.join('\n\n'))
  return result.join('')
}

export function richPaste(plain: string, html: string) {
  if (!/<img\b/i.test(html) || plain.includes('![')) return
  // 模板内容保持惰性。任何原始节点、HTML 属性和事件都不会进入页面。
  const doc = new DOMParser().parseFromString('<template></template>', 'text/html')
  const template = doc.querySelector('template')!
  template.innerHTML = html
  const content = template.content
  const editorBase = new URL('/studio/', location.origin).href
  for (const node of content.querySelectorAll('style,script,iframe,object,svg,noscript,template,[hidden]'))
    node.remove()
  const images: string[] = []
  const marker = '\u0000'
  for (const img of content.querySelectorAll('img')) {
    const src = img.getAttribute('src') || img.getAttribute('data-src') || ''
    images.push(imageMarkdown(img.alt, src, editorBase))
    img.replaceWith(marker)
  }
  if (!images.length) return
  for (const block of content.querySelectorAll('p,li,div,br,pre,tr,h1,h2,h3,h4,h5,h6')) block.after('\n')
  return interleaveImages(plain, (content.textContent || '').split(marker), images)
}
