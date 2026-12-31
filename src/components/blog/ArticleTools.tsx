import { ArrowLeft, Copy, Maximize2, Minimize2 } from 'lucide-react'
import { site } from '../../config/site'
import { copyText } from '../../lib/feedback'

// 两个阅读器共用一个目录按钮挂点，由已有 Contents 岛管理目录和书签。
export function ArticleTopbar({
  hasToc,
  wide = false,
  toggle,
}: {
  hasToc: boolean
  wide?: boolean
  toggle?: () => void
}) {
  return (
    <div className="article-topbar">
      <a href="/blog/" className="back">
        <ArrowLeft size={16} />
        返回技术博客
      </a>
      {hasToc && (
        <div className="reader-switches">
          <button
            type="button"
            className="wide-toggle"
            aria-pressed={wide}
            title="切换宽屏专注阅读"
            data-wide-reading=""
            onClick={toggle}
          >
            <Maximize2 size={14} className="icon-expand" />
            <Minimize2 size={14} className="icon-restore" />
            <span>{wide ? '退出宽屏' : '宽屏阅读'}</span>
          </button>
          <span data-toc-slot="" />
        </div>
      )}
    </div>
  )
}

export function ArticleLicense({ href }: { href?: string }) {
  return (
    <aside className="article-license" aria-label="版权与分享">
      <div>
        <strong>
          {site.name} · {site.brand}
        </strong>
        <p>
          本文采用 <span className="mono">CC BY-NC-SA 4.0</span> 协议共享，欢迎注明出处与原文链接后转载。
        </p>
      </div>
      <button
        type="button"
        className="btn outline"
        data-copy-post-link=""
        onClick={
          href
            ? (event) => {
                const field =
                  event.currentTarget.parentElement?.querySelector<HTMLInputElement>('[data-post-url]')
                if (field) void copyText(new URL(href, location.origin).href, '文章链接', field)
              }
            : undefined
        }
      >
        <Copy size={15} />
        复制文章链接
      </button>
      <input hidden readOnly type="text" data-post-url="" aria-label="文章链接，按 Ctrl+C 或长按复制" />
    </aside>
  )
}
