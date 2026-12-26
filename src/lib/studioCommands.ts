// 此模块只由懒加载的 MarkdownEditor 引用，管理台与编辑器外层仅使用类型。
import { countColumn, type EditorState, type StateCommand } from '@codemirror/state'
import { undo, redo, undoDepth, redoDepth } from '@codemirror/commands'

export function cursorPosition(state: EditorState) {
  const head = state.selection.main.head
  const line = state.doc.lineAt(head)
  return { line: line.number, col: countColumn(line.text, state.tabSize, head - line.from) + 1 }
}

export function historyState(state: EditorState) {
  return { canUndo: undoDepth(state) > 0, canRedo: redoDepth(state) > 0 }
}

export function runHistory(target: Parameters<StateCommand>[0], action: 'undo' | 'redo') {
  if (target.state.readOnly) return false
  return action === 'undo' ? undo(target) : redo(target)
}
