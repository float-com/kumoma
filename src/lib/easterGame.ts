export const easterEvent = 'kumoma:open-easter-game'

export function openEasterGame() {
  // client:idle 水合前的点击只留给本页。Astro 换页替换 body 时不会带走请求。
  document.body.dataset.easterRequest = 'true'
  document.dispatchEvent(new Event(easterEvent))
}

// 只计访客主动逗松鼠，自动上演的小剧场不会弹出邀请。
export function nutInvitation(button: HTMLButtonElement, signal: AbortSignal) {
  let visits = 0
  let timer = 0
  function schedule() {
    clearTimeout(timer)
    timer = window.setTimeout(() => button.removeAttribute('data-offered'), 6800)
  }
  button.addEventListener('click', (event) => {
    event.stopPropagation()
    openEasterGame()
  }, { signal })
  signal.addEventListener('abort', () => clearTimeout(timer), { once: true })
  return (gift: boolean) => {
    if (++visits < 2 && !gift) return
    button.setAttribute('data-offered', '')
    schedule()
  }
}
