import DOMPurify from 'dompurify'
import type { Tokens } from 'marked'
import { imageReference } from './imageReferences'
import { imageAlignment, imageReferrerPolicy } from './mediaPolicy'

// 独立的清洗器只处理正文，避免影响代码高亮、公式或其他 DOMPurify 调用。
// 原始 HTML 中的图片同样先摘下地址，验证后才允许浏览器发起请求。
export const articleCleaner = DOMPurify(window)
const rawSources = new WeakMap<Element, string>()
articleCleaner.addHook('uponSanitizeAttribute', (node, event) => {
  if (node.nodeName === 'IMG' && event.attrName === 'src') {
    rawSources.set(node, event.attrValue)
    event.keepAttr = false
  }
})

type Reason = 'local' | 'unsafe' | 'broken'
function placeholder(reason: Reason, alt: string, path: string, editing: boolean) {
  const card = document.createElement('figure')
  card.className = 'md-img-placeholder'
  card.dataset.reason = reason
  const heading = document.createElement('strong')
  heading.textContent =
    reason === 'broken'
      ? '图片加载失败（可能已失效或开启防盗链）'
      : reason === 'unsafe'
        ? '已拦截不安全图片地址'
        : /^(https?:)?\/\//i.test(path)
          ? '图片路径无法直接加载'
          : '本地图片待上传'
  card.append(heading)
  const lines = [alt, path, editing ? '请拖入或粘贴图片替换' : '']
  for (const line of lines) {
    if (!line) continue
    const detail = document.createElement('span')
    detail.textContent = line
    card.append(detail)
  }
  return card
}

export function prepareImage(img: HTMLImageElement, token: Tokens.Image | undefined, zoom: boolean) {
  const ref = imageReference(token?.href ?? rawSources.get(img) ?? '')
  const alt = token?.text || img.alt || '文章配图'
  function replace(reason: Reason) {
    const target = img.closest('button.zoom-button') ?? img
    const link = img.closest('a')
    const standalone =
      link && link.childElementCount === 1 && !link.textContent?.trim() && link.firstElementChild === img
    const card = placeholder(reason, alt, ref.summary, !zoom)
    if (standalone) link.replaceWith(card)
    else target.replaceWith(card)
  }
  if (ref.reason) {
    replace(ref.reason)
    return
  }
  img.alt = alt
  if (token?.title) img.title = token.title
  img.loading = 'lazy'
  img.referrerPolicy = imageReferrerPolicy(ref.url)
  const align = imageAlignment(ref.url)
  if (align) img.classList.add(align)
  if (zoom && !img.closest('a')) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'zoom-button'
    button.ariaLabel = '放大图片 ' + img.alt
    img.replaceWith(button)
    button.append(img)
  }
  // 即便命中浏览器的失败缓存，也能先监听再开始加载。
  img.addEventListener('error', () => replace('broken'), { once: true })
  img.src = ref.url
}
