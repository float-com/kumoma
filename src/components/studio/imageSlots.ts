import { MapMode, type EditorState, type Transaction } from '@codemirror/state'
import { isolateHistory } from '@codemirror/commands'
import type { EditorView } from '@codemirror/view'

type Slot = { pos: number; valid: boolean }

// 每次打开文稿创建一份。Map 的登记顺序同时就是同一位置多张图片的排版顺序。
export function createImageSlots() {
  const slots = new Map<number, Slot>()
  let sequence = 0

  function reserve(count: number, pos: number) {
    return Array.from({ length: count }, () => {
      const id = ++sequence
      slots.set(id, { pos, valid: true })
      return id
    })
  }

  function track(tr: Transaction) {
    if (!slots.size || !tr.docChanged) return
    // TrackDel 保留恰好落在删除边界上的点。整篇替换时，连首尾的原位置也已失去上下文。
    let replaced = false
    tr.changes.iterChangedRanges((from, to) => {
      if (from === 0 && to > 0 && to === tr.startState.doc.length) replaced = true
    })
    for (const slot of slots.values()) {
      if (!slot.valid) continue
      const next = tr.changes.mapPos(slot.pos, 1, MapMode.TrackDel)
      if (next === null || replaced) slot.valid = false
      else slot.pos = next
    }
  }

  function relocateLost(state: EditorState, destination: 'cursor' | 'end') {
    const pos = destination === 'end' ? state.doc.length : state.selection.main.to
    for (const slot of slots.values()) {
      if (slot.valid) continue
      slot.pos = pos
      slot.valid = true
    }
  }

  function insert(view: Pick<EditorView, 'state' | 'dispatch'>, refs: ReadonlyMap<number, string>, retry: boolean) {
    const groups = new Map<number, { from: number; insert: string }>()
    for (const id of refs.keys()) {
      const slot = slots.get(id)
      if (!slot?.valid) continue
      const from = slot.pos
      const prefix = from && view.state.doc.sliceString(from - 1, from) !== '\n' ? '\n' : ''
      groups.set(from, { from, insert: prefix })
    }
    if (!groups.size) return

    // 失败项不向正文写入占位符。记录它在成功项之间的边界，同一点反复部分成功也能按序补齐。
    const pending: { slot: Slot; group: { insert: string }; offset: number }[] = []
    for (const [id, slot] of slots) {
      if (!slot.valid) continue
      const group = groups.get(slot.pos)
      if (!group) continue
      const ref = refs.get(id)
      if (ref) {
        group.insert += ref + '\n'
        slots.delete(id)
      } else pending.push({ slot, group, offset: group.insert.length })
    }
    const changes = [...groups.values()].sort((a, b) => a.from - b.from)
    const first = changes[0]
    view.dispatch({
      changes,
      // 重试只插入，保留此时任意位置的选区，让 CM 自行映射。
      selection: retry ? undefined : { anchor: first.from + first.insert.length },
      annotations: isolateHistory.of('full'),
      scrollIntoView: !retry,
      userEvent: 'input.image',
    })
    // dispatch 中的 updateListener 已将同一点的锚点同步推到插入段末尾，只退回各自右侧的内容。
    for (const { slot, group, offset } of pending) slot.pos -= group.insert.length - offset
  }

  return {
    reserve,
    track,
    insert,
    lost: (id: number) => !slots.get(id)?.valid,
    relocateLost,
    clear: () => slots.clear(),
  }
}
