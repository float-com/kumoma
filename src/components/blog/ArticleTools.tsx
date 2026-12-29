import { ArrowLeft, Copy, Maximize2, Minimize2 } from 'lucide-react'
import { site } from '../../config/site'
import { copyText } from '../../lib/feedback'

// 静态页仅服务端渲染这两块标记，交互由 BlogLayout 绑定。在线阅读器由 React 驱动。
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
