import { useEffect, useRef, useState } from 'react'
import type { Article, EditorEntry } from '../../lib/api'
import {
  listSnapshots,
  newDraftId,
  removeSnapshot,
  snapshotDiffers,
  writeSnapshot,
  type Recovery,
  type Snapshot,
} from '../../lib/studioSnapshots'

const handoff = 'kumoma-studio-recovery'

// 页面实际退出时才交接最后一个实例，复制标签页不会继承仍在编辑的实例。
function previousInstance() {
  try {
    const id = sessionStorage.getItem(handoff)
    sessionStorage.removeItem(handoff)
    return id
  } catch {
    return null
  }
}

export function useDraftRecovery(entries?: EditorEntry[]) {
  const [previous] = useState(previousInstance)
  const [choices, setChoices] = useState<Recovery[]>([])
  const [snapshot, select] = useState<Recovery | null>(null)
  const instance = useRef('')
  const owned = useRef<Recovery | null>(null)
  const restored = useRef<Recovery | null>(null)

  function clearOwn() {
    for (const saved of [owned.current, restored.current]) {
      if (saved) removeSnapshot(saved.original, undefined, saved)
    }
    owned.current = restored.current = null
  }

  useEffect(() => {
    const transfer = (event: PageTransitionEvent) => {
      if (event.persisted || !owned.current) return
      try {
        sessionStorage.setItem(handoff, owned.current.instanceId!)
      } catch {
        /* 没有会话存储时，仍可从列表中手动恢复。 */
      }
    }
    window.addEventListener('pagehide', transfer)
    document.addEventListener('kumoma:discard-draft', clearOwn)
    return () => {
      window.removeEventListener('pagehide', transfer)
      document.removeEventListener('kumoma:discard-draft', clearOwn)
    }
  }, [])

  function open(original: string, draft: Article, tags: string, imported: boolean) {
    // 在切换成功之后才调用，网络失败和取消不会到这里。
    clearOwn()
    instance.current = newDraftId()
    const available = imported
      ? []
      : listSnapshots(original || undefined).filter((item) => {
          // 从新稿入口也可找回已被另一端改名或删除的本机稿。
          const orphan = !original && entries && !entries.some((p) => p.slug === item.original)
          return (item.original === original || orphan) && snapshotDiffers(item, draft, tags)
        })
    setChoices(available)
    select(available.find((item) => item.instanceId === previous) ?? available[0] ?? null)
  }

  function persist(original: string, data: Snapshot) {
    if (!instance.current) instance.current = newDraftId()
    const item = { ...data, instanceId: instance.current }
    if (!writeSnapshot(original, item)) return false
    owned.current = { ...item, original }
    // 新实例确实写入后再交接。若配额不足，保留先前可恢复的副本。
    if (restored.current) {
      removeSnapshot(restored.current.original, undefined, restored.current)
      restored.current = null
    }
    return true
  }

  const isOwn = (saved: Recovery) => !saved.instanceId || saved.instanceId === previous
  function accept(saved: Recovery) {
    // 恢复其他标签的内容只复制，不接管或清理对方的写入槽。
    if (isOwn(saved)) restored.current = saved
    select(null)
  }

  function discard() {
    if (!snapshot) return
    if (isOwn(snapshot)) removeSnapshot(snapshot.original, undefined, snapshot)
    const remaining = choices.filter((item) => item !== snapshot)
    setChoices(remaining)
    select(remaining[0] ?? null)
  }

  return {
    open,
    persist,
    clearOwn,
    snapshot,
    choices,
    select,
    discard,
    accept,
    canDiscard: !!snapshot && isOwn(snapshot),
  }
}
