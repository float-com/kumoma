import { achievements, achievementKey, type AchievementId } from '../config/achievements'

export type Notice = {
  title: string
  detail?: string
  kind: 'copy' | 'note' | 'warning' | 'achievement'
  merged?: boolean
  secret?: boolean
}

export function notify(title: string, kind: Notice['kind'], detail?: string) {
  document.dispatchEvent(new CustomEvent<Notice>('kumoma:toast', { detail: { title, kind, detail } }))
}

// 隐私模式禁用存储时，徽章在当前文档中仍然有效。
const earned = new Set<AchievementId>()

export function badges() {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(achievementKey) || '[]')
    if (Array.isArray(saved)) {
      for (const item of achievements) if (saved.includes(item.id)) earned.add(item.id)
    }
  } catch {
    /* 保留本次访问的进度 */
  }
  return earned
}

export function unlock(id: AchievementId) {
  const item = achievements.find((a) => a.id === id)
  if (!item || badges().has(id)) return
  earned.add(id)
  try {
    localStorage.setItem(achievementKey, JSON.stringify([...earned]))
  } catch {
    /* 本次访问内去重 */
  }
  document.dispatchEvent(new CustomEvent('kumoma:achievement', { detail: item }))
}

// 仅延后展示，成就写入和徽章柜更新仍在 unlock 中立即完成。
export function watchAchievements(show: (notice: Notice, finished: () => void) => () => void) {
  type Badge = (typeof achievements)[number]
  const pending = new Map<AchievementId, Badge>()
  let timer = 0
  let dismiss: (() => void) | undefined
  function busy() {
    return (
      document.hidden ||
      document.documentElement.dataset.studioFocus === 'true' ||
      document.querySelector('dialog[open]') ||
      document.activeElement?.closest('form, input, textarea, select, [contenteditable="true"]')
    )
  }
  function pause() {
    clearTimeout(timer)
    dismiss?.()
    dismiss = undefined
  }
  function sync() {
    if (!pending.size) return
    if (busy()) return pause()
    if (dismiss) return
    clearTimeout(timer)
    // 首次 pointerdown 解锁会早于 click 打开试玩。给弹窗挂载、焦点恢复留出时间。
    timer = window.setTimeout(() => {
      if (busy()) return
      const first = pending.values().next().value
      if (!first) return
      const secret = pending.get('slacker')
      const notice =
        pending.size > 1
          ? {
              title: `收下 ${pending.size} 枚徽章`,
              merged: true,
              ...(secret && { detail: secret.name + ' · ' + secret.detail }),
            }
          : { title: first.name, detail: first.detail }
      dismiss = show({ ...notice, kind: 'achievement', ...(secret && { secret: true }) }, () => {
        pending.clear()
        dismiss = undefined
      })
    }, 160)
  }
  document.addEventListener('kumoma:achievement', (event) => {
    const item = (event as CustomEvent<Badge>).detail
    if (pending.has(item.id)) return
    pause()
    pending.set(item.id, item)
    sync()
  })
  for (const type of ['kumoma:dialog', 'focusin', 'focusout', 'visibilitychange', 'astro:after-swap'])
    document.addEventListener(type, sync)
  new MutationObserver(sync).observe(document.documentElement, {
    subtree: true,
    attributes: true,
    attributeFilter: ['data-studio-focus', 'open'],
  })
}

export async function copyText(text: string, label: string, fallback: Node) {
  try {
    await navigator.clipboard.writeText(text)
    notify(label + '已复制', 'copy')
    return true
  } catch {
    if (fallback instanceof HTMLInputElement) {
      fallback.value = text
      fallback.hidden = false
      fallback.focus({ preventScroll: true })
      fallback.select()
      fallback.addEventListener(
        'blur',
        () => {
          fallback.hidden = true
        },
        { once: true },
      )
    } else {
      window.getSelection()?.selectAllChildren(fallback)
    }
    notify('请手动复制' + label, 'warning', '浏览器未允许写入剪贴板。')
    return false
  }
}
