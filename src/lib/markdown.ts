import { marked } from 'marked'
import DOMPurify from 'dompurify'
import { outlineTokens } from './scrollSync'
import { enhanceCode } from './codeBlocks'
import { headingAnchors } from './headingAnchors'
import { mathLexer, type Formula } from './mathTokens'
import { imageAlignment, imageReferrerPolicy } from './mediaPolicy'

export type Heading = { id: string; text: string; sub: boolean }

function safeLink(value: string, image = false) {
  if (!value || /[\u0000-\u0020\\]/.test(value) || value.startsWith('//')) return false
  try {
    const url = new URL(value, location.href)
    return (
      ['https:', 'http:'].includes(url.protocol) || (!image && ['mailto:', 'tel:'].includes(url.protocol))
    )
  } catch {
    return false
  }
}

export function renderMarkdown(
  root: HTMLElement,
  source: string,
  signal: AbortSignal,
  zoom: boolean,
): Heading[] {
  // 任务项以只读字符保留勾选状态，表单控件不进入清洗白名单。
  const renderer = new marked.Renderer()
  renderer.checkbox = ({ checked }) => (checked ? '☑︎ ' : '☐ ')
  const mathMarker = 'km-math-' + Math.random().toString(36).slice(2) + '-'
  const math = mathLexer(mathMarker)
  const { tokens, positions } = outlineTokens(source, math.lex)
  const heading = renderer.heading.bind(renderer)
  // 临时类名只在本次清洗中传递行号，外部 HTML 的 data-* 仍不放行。
  const marker = 'km-outline-' + Math.random().toString(36).slice(2) + '-'
  renderer.heading = (token) => {
    const item = positions.get(token)
    const html = heading(token)
    return item ? html.replace(/^<h([1-6])>/, '<h$1 class="' + marker + item.line + '">') : html
  }
  const fragment = DOMPurify.sanitize(marked.parser(tokens, { gfm: true, renderer }), {
    RETURN_DOM_FRAGMENT: true,
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
    ALLOWED_TAGS: [
      'a',
      'p',
      'img',
      'em',
      'strong',
      'del',
      's',
      'br',
      'blockquote',
      'ol',
      'ul',
      'li',
      'h1',
      'h2',
      'h3',
      'h4',
      'h5',
      'h6',
      'hr',
      'table',
      'thead',
      'tbody',
      'tr',
      'th',
      'td',
      'code',
      'pre',
      'kbd',
      'sup',
      'sub',
      'details',
      'summary',
    ],
    ALLOWED_ATTR: ['href', 'src', 'alt', 'title', 'class', 'start'],
  })
  if (!fragment) {
    root.textContent = source
    return []
  }
  // 输入的类名不能影响页面控件。只读取围栏语言，图标和复制按钮均在清洗后创建。
  const formulas = new Map<HTMLElement, Formula>()
  for (const el of fragment.querySelectorAll('[class]')) {
    if (el.tagName === 'KBD' && el.className.startsWith(mathMarker) && !el.closest('pre,code')) {
      const formula = math.formulas[Number(el.className.slice(mathMarker.length))]
      if (formula) {
        const node = document.createElement('span')
        node.textContent = formula.raw
        node.className = formula.display ? 'md-formula display-math' : 'md-formula'
        el.replaceWith(node)
        formulas.set(node, formula)
        continue
      }
    }
    if (el instanceof HTMLElement && el.className.startsWith(marker) && /^H[1-6]$/.test(el.tagName))
      el.dataset.sourceLine = el.className.slice(marker.length)
    const language = el.className.match(/^language-([\w+-]{1,32})$/i)?.[1]
    if (language && el.matches('pre > code') && el.parentElement)
      el.parentElement.dataset.language = language.toLowerCase()
    el.removeAttribute('class')
  }
  // 仅正文分配页面级锚点，写作台可同时存在两个同名预览。
  const anchors = headingAnchors((id) => {
    const node = document.getElementById(id)
    return !!node && !root.contains(node)
  })
  if (zoom) {
    for (const el of fragment.querySelectorAll('h1,h2,h3,h4,h5,h6'))
      el.id = anchors.add(el.textContent?.trim() ?? '')
  }
  for (const link of fragment.querySelectorAll('a')) {
    const href = link.getAttribute('href') || ''
    const target = zoom && href.startsWith('#') && anchors.resolve(href)
    if (target) link.setAttribute('href', '#' + encodeURIComponent(target))
    else if (!safeLink(href)) {
      link.removeAttribute('href')
      continue
    }
    link.rel = 'noopener noreferrer'
  }
  for (const img of fragment.querySelectorAll('img')) {
    if (!safeLink(img.getAttribute('src') || '', true)) {
      img.remove()
      continue
    }
    img.alt = img.alt || '文章配图'
    img.loading = 'lazy'
    const src = img.getAttribute('src') || ''
    img.referrerPolicy = imageReferrerPolicy(src)
    const align = imageAlignment(src)
    if (align) img.classList.add(align)
    if (zoom && !img.closest('a')) {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'zoom-button'
      button.ariaLabel = '放大图片 ' + img.alt
      img.replaceWith(button)
      button.append(img)
    }
  }
  const headings = [...fragment.querySelectorAll<HTMLElement>('h2,h3')].map((el, i) => {
    return { id: el.id, text: el.textContent || '章节 ' + (i + 1), sub: el.tagName === 'H3' }
  })
  const snippets = [
    ...fragment.querySelectorAll<HTMLElement>('pre[data-language]:not([data-language="mermaid"]) > code'),
  ]
  if (snippets.length)
    void import('./highlight')
      .then(({ default: hljs }) => {
        if (signal.aborted) return
        for (const code of snippets) {
          const language = code.parentElement?.dataset.language
          if (!language || !hljs.getLanguage(language) || (code.textContent?.length ?? 0) > 50000) continue
          const highlighted = hljs.highlight(code.textContent || '', {
            language,
            ignoreIllegals: true,
          }).value
          const output = DOMPurify.sanitize(highlighted, {
            RETURN_DOM_FRAGMENT: true,
            ALLOWED_TAGS: ['span'],
            ALLOWED_ATTR: ['class'],
          })
          if (output) code.replaceChildren(output)
        }
      })
      .catch(() => {
        /* 不支持的语言保留纯文本 */
      })
  root.replaceChildren(fragment)
  if (formulas.size && !signal.aborted)
    void import('./math')
      .then(({ typeset }) => typeset(formulas, signal))
      .catch(() => {
        /* 弱网下保留已插入的公式源码 */
      })
  enhanceCode(root, signal)
  return headings
}
