import test from 'node:test'
import assert from 'node:assert/strict'
import { EditorState } from '@codemirror/state'
import { history, isolateHistory } from '@codemirror/commands'
import { validSlug } from '../src/lib/articles.ts'
import { slugifyTitle, extractSummary, formatChange } from '../src/lib/studioMarkdown.ts'
import { cursorPosition, historyState, runHistory } from '../src/lib/studioCommands.ts'

test('标题生成稳定的中英文 Slug，兼容全角、连续分隔符和特殊字符', () => {
  assert.equal(slugifyTitle('  云隙 · Python / C++ 与 Java 01！'), '云隙-python-c-与-java-01')
  assert.equal(slugifyTitle('ＡＢＣ＿１２３...茶'), 'abc-123-茶')
  assert.equal(slugifyTitle('Foo___--Bar'), 'foo-bar')
  assert.equal(slugifyTitle('a'.repeat(63) + '-hello'), 'a'.repeat(63))
  for (const title of [
    '博客'.repeat(65),
    '光'.repeat(63) + '𠮷',
    '𠮷人',
    '😃中文·👋',
    '#',
    '',
    '---',
    '\\a/b',
    'a'.repeat(110),
  ]) {
    const slug = slugifyTitle(title)
    assert.ok(slug.length <= 64 && validSlug(slug), slug)
    assert.doesNotMatch(slug, /^-|-$|--/)
  }
})

test('空白或纯标点标题使用本地时间戳，精确至秒', () => {
  for (const title of ['', ' \t \n', '★ ✦ --', '。・。', '📷', '™ ℃']) {
    assert.equal(slugifyTitle(title, new Date(2026, 0, 2, 3, 4, 5)), 'draft-20260102-030405')
  }
})

test('首段提取略过标题、代码、纯图片和分割线，保留可读链接与行内代码', () => {
  const input = [
    '# 标题',
    '',
    '~~~python',
    'print("忽略")',
    '~~~',
    '',
    '    code block',
    '',
    '![封面](/cdn/1.png)',
    '',
    '[![图](photo.jpg)](https://example.org)',
    '',
    '---',
    '',
    '这是 **云隙** 的 [编辑器](https://example.net/a_(b))，请看 `a_b`。',
    '下一行有 *强调* 和 ~~修订~~。',
    '',
    '不要这一段。',
  ].join('\r\n')
  assert.equal(extractSummary(input), '这是 云隙 的 编辑器，请看 a_b。 下一行有 强调 和 修订。')
  assert.equal(extractSummary('文章标题\n===\n\n![一](1.png)\n![二](2.png)\n正文'), '正文')
  assert.equal(extractSummary('### a\n\n```ts\n// # a\n```\n\n![x](img.jpg)'), '')
})

test('摘要支持嵌套段落、自选长度与默认 120 字，不截断增补字符', () => {
  assert.equal(extractSummary('> 一段 **摘录**\n\n正文'), '一段 摘录')
  assert.equal(extractSummary('- [x] **整理**资料\n- 第二项'), '整理资料')
  assert.equal(extractSummary('风' + '叶'.repeat(130)), '风' + '叶'.repeat(119))
  assert.equal(extractSummary('云𠮷树', 2), '云𠮷')
  assert.equal(extractSummary('文章', 0), '')
  assert.equal(extractSummary('文章', -2), '')
  assert.equal(extractSummary(''), '')
})

test('CM6 光标取选区活动端，行列从 1 计数，正确展开 Tab 与组合字符', () => {
  const state = EditorState.create({ doc: '标题\n\t云🌿\n', extensions: [EditorState.tabSize.of(4)] })
  const at = (anchor, head = anchor) => cursorPosition(state.update({ selection: { anchor, head } }).state)
  assert.deepEqual(at(0), { line: 1, col: 1 })
  assert.deepEqual(at(1, 3), { line: 2, col: 1 })
  assert.deepEqual(at(4), { line: 2, col: 5 })
  assert.deepEqual(at(7), { line: 2, col: 7 })
  assert.deepEqual(at(7, 1), { line: 1, col: 2 })
  assert.deepEqual(at(state.doc.length), { line: 3, col: 1 })
})

test('CM6 原生撤销重做在四级标题与整段粘贴间逐步恢复，首行标题不挪动', () => {
  const target = {
    state: EditorState.create({ extensions: [history()] }),
    dispatch: (tr) => {
      target.state = tr.state
    },
  }
  const change = (spec) =>
    target.dispatch(target.state.update({ ...spec, annotations: isolateHistory.of('full') }))
  const raw = '# 保留我\n\n## 小节'
  assert.deepEqual(historyState(target.state), { canUndo: false, canRedo: false })
  assert.equal(runHistory(target, 'undo'), false)
  change({ changes: { from: 0, insert: raw }, userEvent: 'input.paste' })
  change(formatChange('h4', raw, { from: raw.length, to: raw.length }))
  assert.equal(target.state.doc.toString(), '# 保留我\n\n#### 小节')
  assert.equal(runHistory(target, 'undo'), true)
  assert.equal(target.state.doc.toString(), raw)
  assert.deepEqual(historyState(target.state), { canUndo: true, canRedo: true })
  assert.ok(runHistory(target, 'undo'))
  assert.equal(target.state.doc.toString(), '')
  assert.ok(runHistory(target, 'redo'))
  assert.equal(target.state.doc.toString(), raw)
  assert.ok(runHistory(target, 'redo'))
  assert.equal(runHistory(target, 'redo'), false)
  assert.deepEqual(historyState(target.state), { canUndo: true, canRedo: false })
})

test('CM6 只读期间工具栏不得改动撤销栈', () => {
  const before = EditorState.create({ extensions: [history(), EditorState.readOnly.of(true)] })
  const state = before.update({ changes: { from: 0, insert: '待保存' } }).state
  assert.ok(historyState(state).canUndo)
  const target = { state, dispatch: () => assert.fail('只读状态不应提交事务') }
  for (const action of ['undo', 'redo']) assert.equal(runHistory(target, action), false)
})
