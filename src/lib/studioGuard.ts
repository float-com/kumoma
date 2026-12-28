export function discardDraft() {
  document.dispatchEvent(new Event('kumoma:discard-draft'))
}

// Astro 5 若仅在 before-preparation 阻止默认行为，会退回整页导航。
// 所以在可取消的入口（包括搜索结果的键盘点击）确认，实际换页后才放弃本机修订。
export function guardStudio(isDirty = () => true, freeze: (pending: boolean) => void = () => {}) {
  const controller = new AbortController()
  const { signal } = controller
  const capture = { signal, capture: true }
  let here = new URL(location.href)
  let index = history.state?.index
  let returning = false
  let confirmed: string | null = null
  let preparation: DocumentEventMap['astro:before-preparation'] | null = null
  let discardOnSwap = false
  const release = () => {
    if (!preparation) return
    preparation = null
    discardOnSwap = false
    freeze(false)
  }
  const samePage = (url: URL) => url.pathname === here.pathname && url.search === here.search
  const allow = (url: URL) => {
    confirmed = null
    if (!isDirty()) return true
    if (confirm('有更改尚未保存，确定离开写作台并放弃本次更改？')) {
      confirmed = url.href
      return true
    }
    document.dispatchEvent(new Event('kumoma:route-cancel'))
    return false
  }
  window.addEventListener(
    'beforeunload',
    (e) => {
      release()
      if (isDirty()) e.preventDefault()
    },
    { signal },
  )
  window.addEventListener(
    'click',
    (e) => {
      if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return
      const link = e.target instanceof Element && e.target.closest<HTMLAnchorElement>('a[href]')
      if (
        !link ||
        link.hasAttribute('download') ||
        link.hasAttribute('data-astro-reload') ||
        (link.target && link.target !== '_self')
      )
        return
      const target = new URL(link.href, here)
      if (target.origin !== here.origin || (samePage(target) && target.hash)) return
      if (!allow(target)) {
        e.preventDefault()
        e.stopImmediatePropagation()
      }
    },
    capture,
  )
  window.addEventListener(
    'hashchange',
    () => {
      const current = new URL(location.href)
      if (samePage(current)) {
        here = current
        index = history.state?.index
      }
    },
    { signal },
  )
  document.addEventListener(
    'kumoma:before-traverse',
    (e) => {
      if (returning) {
        returning = false
        e.preventDefault()
        return
      }
      const target = new URL(location.href)
      const next = history.state?.index
      if (samePage(target) || !Number.isInteger(next) || !Number.isInteger(index)) return
      if (!allow(target)) {
        e.preventDefault()
        // popstate 发生时地址已经变化，回到原历史项，不添加伪历史。
        const delta = index - next
        if (delta) {
          returning = true
          history.go(delta)
        }
      }
    },
    { signal },
  )
  document.addEventListener(
    'astro:before-preparation',
    (e) => {
      release()
      const approved = confirmed === e.to.href
      confirmed = null
      if (e.defaultPrevented || e.signal.aborted) return
      preparation = e
      discardOnSwap = approved
      freeze(true)
      const cancel = () => {
        if (preparation === e) release()
      }
      e.signal.addEventListener('abort', cancel, { once: true, signal })
      // 其他监听器可能同步取消；Astro 的 loader 也可能在请求失败后才取消。
      queueMicrotask(() => {
        if (e.defaultPrevented) cancel()
      })
      const load = e.loader
      e.loader = async () => {
        try {
          await load()
        } catch (error) {
          cancel()
          throw error
        }
        if (e.defaultPrevented) cancel()
      }
    },
    { signal },
  )
  // 取消准备时 Astro 不一定发送 after-preparation，也可能回退为整页跳转。
  // 只用一个随编辑器卸载的监听器，且只能在同一次导航确实换页时丢弃。
  document.addEventListener(
    'astro:before-swap',
    (event) => {
      const pending = preparation
      if (!pending || !discardOnSwap || pending.signal !== event.signal) return
      discardOnSwap = false
      if (!pending.signal.aborted && !pending.defaultPrevented) discardDraft()
    },
    { signal },
  )
  document.addEventListener('astro:after-swap', release, { signal })
  return () => controller.abort()
}
