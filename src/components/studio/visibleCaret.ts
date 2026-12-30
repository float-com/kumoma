import { EditorView } from '@codemirror/view'

// ResizeObserver 收到的是新尺寸。平时在 CM 的测量阶段记住旧视口内真正可见的插入点，
// 避免旋转时用新尺寸作判断，或把正在翻阅前文的作者拉回到文末。
export function trackVisibleCaret(view: EditorView) {
  const scroller = view.scrollDOM
  let width = scroller.clientWidth
  let height = scroller.clientHeight
  let visible: number | null = null
  let restoring = false
  const lifetime = new AbortController()
  const { signal } = lifetime
  const resized = () => scroller.clientWidth !== width || scroller.clientHeight !== height
  function caret() {
    const { main, ranges } = view.state.selection
    if (view.composing || !main.empty || ranges.length !== 1 || !height || !width) return null
    if (scroller.closest('[hidden], [inert]') || document.querySelector('dialog[open]')) return null
    return main.head
  }
  function inView(head: number) {
    const pos = view.coordsAtPos(head)
    const box = scroller.getBoundingClientRect()
    return !!pos && pos.top >= box.top - 1 && pos.bottom <= box.bottom + 1
  }
  function remember() {
    view.requestMeasure({
      key: remember,
      read() {
        if (restoring || resized()) return
        const head = caret()
        // 保存按钮会先夺走焦点，随后才收到错误响应。失焦本身不抹掉已记录的位置。
        if (view.hasFocus) visible = head !== null && inView(head) ? head : null
        else if (head !== visible) visible = null
      },
    })
  }
  const observer = new ResizeObserver(() => {
    if (!resized()) return
    const grew = scroller.clientHeight > height
    const shrankWhileBlurred = !view.hasFocus && scroller.clientHeight < height
    width = scroller.clientWidth
    height = scroller.clientHeight
    const head = visible
    if (head === null || head !== caret()) {
      visible = null
      // 输入首字清除错误条时，尺寸变化可能让上一轮测量跳过新插入点。
      if (grew && view.hasFocus) remember()
      return
    }
    const eligible = () => (view.hasFocus || shrankWhileBlurred) && head === caret() && visible === head
    if (!eligible()) return
    restoring = true
    view.requestMeasure({
      key: observer,
      read: () => eligible() && !inView(head),
      write(needsScroll) {
        // CM 禁止在测量回调内部再次 dispatch。只调整滚动，不改选区、焦点和撤销历史。
        queueMicrotask(() => {
          restoring = false
          if (signal.aborted || !needsScroll || !eligible()) return
          view.dispatch({ effects: EditorView.scrollIntoView(head, { y: 'nearest', yMargin: 8 }) })
        })
      },
    })
  })
  observer.observe(scroller)
  scroller.addEventListener('scroll', remember, { passive: true, signal })
  scroller.addEventListener('pointerup', remember, { passive: true, signal })
  const cancel = () => {
    visible = null
  }
  const panes = scroller.closest('.writing-area')
  for (const type of ['pointerdown', 'wheel', 'touchstart'])
    panes?.addEventListener(type, cancel, { signal, passive: true })
  return {
    remember,
    destroy() {
      lifetime.abort()
      observer.disconnect()
    },
  }
}
