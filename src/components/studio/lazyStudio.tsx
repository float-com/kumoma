import { Component, createElement, lazy, type ComponentType } from 'react'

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
  let SectionView = lazy(load)
  return class StudioBoundary extends Component<P & { exportDraft?: () => void }> {
    state = { failed: false }
    static getDerivedStateFromError() {
      return { failed: true }
    }
    retry = () => {
      SectionView = lazy(() => reloadSection(name))
      this.setState({ failed: false })
    }
    render() {
      if (!this.state.failed) return createElement(SectionView as ComponentType<P>, this.props)
      return (
        <section className="studio-retry" role="alert">
          <p>
            {name === 'MarkdownEditor'
              ? '编辑器暂时无法加载。正文仍保留在画布中，可先导出 Markdown。'
              : '文章库暂时无法加载，其他管理功能仍可使用。'}
          </p>
          <button type="button" className="btn primary cut" onClick={this.retry}>
            {name === 'MarkdownEditor' ? '重试加载编辑器' : '重试加载文章库'}
          </button>
          {this.props.exportDraft && (
            <button className="btn outline" type="button" onClick={this.props.exportDraft}>
              导出 Markdown
            </button>
          )}
        </section>
      )
    }
  }
}
