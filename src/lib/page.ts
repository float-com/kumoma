// Astro 的打包脚本只执行一次，页面上的节点则会随路由更换。
export function onPage(mount: (signal: AbortSignal) => void) {
  let current: AbortController | undefined
  document.addEventListener('astro:before-swap', () => current?.abort())
  document.addEventListener('astro:page-load', () => {
    current?.abort()
    current = new AbortController()
    mount(current.signal)
  })
}
