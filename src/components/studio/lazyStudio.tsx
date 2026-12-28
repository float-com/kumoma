import { Component, createElement, lazy, Suspense, type ComponentType } from 'react'

type Section = 'ArticleEditor' | 'MarkdownEditor'
let retryId = 0

// React.lazy 和浏览器模块表都会缓存失败。重试需同时换 lazy 实例和实际请求地址。
async function reloadSection(name: Section) {
  let path = '/src/components/studio/' + name + '.tsx'
  if (import.meta.env.PROD) {
    const response = await fetch('/studio/editor-assets.json', { cache: 'no-store' })
    if (!response.ok) throw Error('写作台资源清单暂不可用')
    path = (await response.json())[name]
    if (
      typeof path !== 'string' ||
      !/^\/_astro\/[\w.-]+\.js$/.test(path) ||
      !path.startsWith('/_astro/' + name + '.')
    )
      throw Error('写作台分块地址无效')
  }
  return import(/* @vite-ignore */ path + '?retry=' + Date.now() + '-' + ++retryId)
}

// 编辑器的边界只包住 CodeMirror。文章模型、预览、快照和导出都由外层画布持有。
export function lazyStudio<P extends object>(
  name: Section,
  load: () => Promise<{ default: ComponentType<P> }>,
) {
  return class StudioBoundary extends Component<
    P & { exportDraft?: () => void; onUnavailable?: () => void }
  > {
    // React.lazy 会记住被拒绝的 Promise。新画布必须从自己的首次加载开始。
    state = { failed: false, retried: false, SectionView: lazy(load) }
    static getDerivedStateFromError() {
      return { failed: true }
    }
    componentDidCatch() {
      this.props.onUnavailable?.()
    }
    retry = () => {
      this.setState({ failed: false, retried: true, SectionView: lazy(() => reloadSection(name)) })
    }
    render() {
      const { failed, retried, SectionView } = this.state
      // Suspense 必须在实例内，否则首次挂起时 React 会丢弃尚未挂载的实例并重建 lazy。
      if (!failed) {
        const fallback =
          name === 'MarkdownEditor' ? (
            <div className="editor-loading" role="status">
              正在载入编辑器…
            </div>
          ) : (
            <p role="status">正在读取文章库…</p>
          )
        return (
          <Suspense fallback={fallback}>
            {createElement(SectionView as ComponentType<P>, this.props)}
          </Suspense>
        )
      }
      return (
        <section className="studio-retry" role="alert">
          <p>
            {name === 'MarkdownEditor'
              ? '编辑器暂时无法加载。正文仍保留在画布中，可先导出 Markdown。'
              : '文章库暂时无法加载，其他管理功能仍可使用。'}
          </p>
          {retried && <p>站点已更新，请先导出正文后刷新页面以载入最新版本。</p>}
          <button type="button" className="btn primary cut" onClick={this.retry}>
            {name === 'MarkdownEditor' ? '重试加载编辑器' : '重试加载文章库'}
          </button>
          {this.props.exportDraft && (
            <button className="btn outline" type="button" onClick={this.props.exportDraft}>
              导出 Markdown
            </button>
          )}
          {retried && (
            <button className="btn outline" type="button" onClick={() => location.reload()}>
              刷新页面
            </button>
          )}
        </section>
      )
    }
  }
}
