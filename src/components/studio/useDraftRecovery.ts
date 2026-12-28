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

export function useDraftRecovery(entries: EditorEntry[] | undefined, dirty: boolean) {
  const [previous] = useState(previousInstance)
  const [choices, setChoices] = useState<Recovery[]>([])
  const [snapshot, select] = useState<Recovery | null>(null)
  const instance = useRef('')
  const owned = useRef<Recovery | null>(null)
  const restored = useRef<Recovery | null>(null)
  const awaitingList = useRef<{ draft: Article; tags: string } | null>(null)

  function clearOwn() {
    for (const saved of [owned.current, restored.current]) {
      if (saved) removeSnapshot(saved.original, undefined, saved)
    }
    owned.current = restored.current = null
  }

  useEffect(() => {
    const transfer = (event: PageTransitionEvent) => {
      const id = owned.current?.instanceId ?? restored.current?.instanceId ?? previous
      if (event.persisted || !id) return
      try {
        sessionStorage.setItem(handoff, id)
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
  }, [previous])

  // 只有先于文章库打开的空白画布需要补查。用户已跳过的新稿不再弹出。
  useEffect(() => {
    const pending = awaitingList.current
    if (!pending || (!entries && !dirty)) return
    awaitingList.current = null
    if (dirty || !entries) return
    const known = new Set(entries.map((entry) => entry.slug))
    const missing = listSnapshots().filter(
      (item) =>
        item.original && !known.has(item.original) && snapshotDiffers(item, pending.draft, pending.tags),
    )
    if (!missing.length) return
    setChoices([...choices, ...missing])
    if (!snapshot) select(missing.find((item) => item.instanceId === previous) ?? missing[0])
  }, [entries, dirty, choices, snapshot, previous])

  function open(original: string, draft: Article, tags: string, imported: boolean) {
    // 在切换成功之后才调用，网络失败和取消不会到这里。
    clearOwn()
    instance.current = newDraftId()
    awaitingList.current = !original && !imported && !entries ? { draft, tags } : null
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
    // 只接管明确恢复的这份修订，另一标签在同一槽位写入的新版受精确比对保护。
    restored.current = saved
    select(null)
  }

  function dismiss(remove: boolean) {
    if (!snapshot) return
    if (remove) removeSnapshot(snapshot.original, undefined, snapshot)
    const remaining = choices.filter((item) => item !== snapshot)
    setChoices(remaining)
    select(remaining[0] ?? null)
  }

  function deleteSnapshot() {
    if (!snapshot || !confirm('确认删除这份本地快照？删除后无法恢复，不会删除服务器上的文章。')) return
    dismiss(true)
  }

  return {
    open,
    persist,
    clearOwn,
    snapshot,
    choices,
    select,
    discard: () => dismiss(!!snapshot && isOwn(snapshot)),
    deleteSnapshot,
    accept,
    canDiscard: !!snapshot && isOwn(snapshot),
  }
}
