import test from 'node:test'
import assert from 'node:assert/strict'
import { EditorState } from '@codemirror/state'
import { history, undo, redo } from '@codemirror/commands'
import { createImageSlots } from '../src/components/studio/imageSlots.ts'

// 使用实际 CM 事务、选区和历史栈。这里只省略 EditorView 的浏览器绘制。
function editor(doc) {
  const slots = createImageSlots()
  const view = {
    state: EditorState.create({ doc, extensions: [history()] }),
    dispatch(spec) {
      const tr = spec.startState ? spec : view.state.update(spec)
      view.state = tr.state
      slots.track(tr)
    },
  }
  return {
    slots,
    view,
    text: () => view.state.doc.toString(),
    selection: () => {
      const { from, to } = view.state.selection.main
      return view.state.sliceDoc(from, to)
    },
    insert: (pairs, retry = true) => slots.insert(view, new Map(pairs), retry),
  }
}

test('末尾配图首次失败，改稿并另选标题后重试，映射位置、选区和其他文字均保留', () => {
  const doc = '## 先采集\n柔和的室内光。'
  const { slots, view, text, selection, insert } = editor(doc)
  const [id] = slots.reserve(1, doc.length)
  insert([], false)
  view.dispatch({ changes: { from: doc.length, insert: '再补一段。' } })
  view.dispatch({ selection: { anchor: 0, head: 6 } })
  insert([[id, '![配图](/uploads/a.webp)']])
  assert.equal(text(), doc + '再补一段。\n![配图](/uploads/a.webp)\n')
  assert.equal(selection(), '## 先采集')
  assert.ok(undo(view))
  assert.equal(text(), doc + '再补一段。')
  assert.ok(redo(view))
  assert.ok(text().endsWith('![配图](/uploads/a.webp)\n'))
})

test('同批次 A 成功 B 失败 C 成功，前方插入新段后补传 B 仍在 A 与 C 之间', () => {
  const { slots, view, text, insert } = editor('开头\n末段')
  const [a, b, c] = slots.reserve(3, 3)
  insert([[a, 'A'], [c, 'C']], false)
  assert.equal(text(), '开头\nA\nC\n末段')
  view.dispatch({ changes: { from: 0, insert: '引言\n' } })
  insert([[b, 'B']])
  assert.equal(text(), '引言\n开头\nA\nB\nC\n末段')
})

test('全部失败后多轮重试，头尾、连续和不相邻的空位按最初顺序回填，每批只占一次撤销', () => {
  const { slots, view, text, insert } = editor('前文与后文')
  const [a, b, c, d, e, f, g] = slots.reserve(7, 2)
  insert([], false)
  assert.equal(text(), '前文与后文')
  insert([[f, 'F'], [b, 'B']])
  assert.equal(text(), '前文\nB\nF\n与后文')
  insert([[d, 'D']])
  insert([[a, 'A'], [c, 'C'], [e, 'E'], [g, 'G']])
  assert.equal(text(), '前文\nA\nB\nC\nD\nE\nF\nG\n与后文')
  assert.ok(undo(view))
  assert.equal(text(), '前文\nB\nD\nF\n与后文')
})

test('删除原位后不写正文，显式改到反向选区末端或文末，未删除的另一个锚点保持原位', () => {
  for (const destination of ['cursor', 'end']) {
    const { slots, view, text, selection, insert } = editor('前言\n移除\n正文')
    const [a, b] = slots.reserve(2, 4)
    const [c] = slots.reserve(1, 6)
    view.dispatch({ changes: { from: 3, to: 6 } })
    assert.ok(slots.lost(a) && slots.lost(b))
    assert.ok(!slots.lost(c))
    view.dispatch({ selection: { anchor: 2, head: 0 } })
    insert([[a, 'A']])
    assert.equal(text(), '前言\n正文')
    slots.relocateLost(view.state, destination)
    insert([[a, 'A'], [b, 'B'], [c, 'C']])
    assert.equal(selection(), '前言')
    assert.equal(text(), destination === 'end' ? '前言\nC\n正文\nA\nB\n' : '前言\nA\nB\n\nC\n正文')
  }
})

test('整篇替换令边界锚点失效，忽略或换稿清理后旧批次不能回填', () => {
  const { slots, view, text, insert } = editor('原文')
  const [id] = slots.reserve(1, 2)
  view.dispatch({ changes: { from: 0, to: 2, insert: '新文' } })
  assert.ok(slots.lost(id))
  slots.clear()
  slots.relocateLost(view.state, 'end')
  insert([[id, '旧图']])
  assert.equal(text(), '新文')
})
