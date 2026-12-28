const pendingKey = 'kumoma-leaf-relay'
const thankedKey = 'kumoma-leaf-thanked'
const eventName = 'kumoma:leaf-relay'

// 保留未交到 Kumo 手中的叶签，包括先点页脚、后完成首页水合的情况。
type Relay = 'pending' | 'thanked' | null
let memory: Relay = null

function status(): Relay {
  if (memory === 'thanked') return memory
  try {
    if (sessionStorage.getItem(thankedKey) === '1') return 'thanked'
    if (sessionStorage.getItem(pendingKey) === '1') return 'pending'
  } catch {
    // 隐私窗口可在当前文档和 Astro 站内导航中继续接力。
  }
  return memory
}

function setStatus(next: Exclude<Relay, null>) {
  memory = next
  try {
    if (next === 'pending') sessionStorage.setItem(pendingKey, '1')
    else {
      sessionStorage.removeItem(pendingKey)
      sessionStorage.setItem(thankedKey, '1')
    }
  } catch {
    // 内存已更新，存储不可用不影响回顶。
  }
}

export function pickUpLeaf() {
  if (status()) return
  setStatus('pending')
  if (location.pathname === '/' || location.pathname === '/index.html')
    document.dispatchEvent(new CustomEvent(eventName))
}

// 仅由首页的 Kumo 注册。先标记已回应，再执行回调，避免重复挂载或连点重放。
export function watchLeafRelay(callback: () => void) {
  function deliver() {
    if (status() !== 'pending') return
    setStatus('thanked')
    callback()
  }
  document.addEventListener(eventName, deliver)
  deliver()
  return () => document.removeEventListener(eventName, deliver)
}
