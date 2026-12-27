import { achievements, achievementKey, type AchievementId } from '../config/achievements'

export type Notice = { title: string; detail?: string; kind: 'copy' | 'note' | 'warning' | 'achievement' }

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
