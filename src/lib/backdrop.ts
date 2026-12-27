// 选中文字并拖出面板时，浏览器可能把合成的 click 派发给共同祖先 dialog。
export function bindBackdrop(dialog: HTMLDialogElement, close: () => void, signal: AbortSignal) {
  let pointer: number | undefined
  const reset = () => {
    pointer = undefined
  }
  dialog.addEventListener(
    'pointerdown',
    (e) => {
      pointer = e.isPrimary && e.button === 0 && e.target === dialog ? e.pointerId : undefined
    },
    { signal, capture: true },
  )
  dialog.addEventListener(
    'pointerup',
    (e) => {
      if (e.pointerId !== pointer || e.target !== dialog) reset()
    },
    { signal, capture: true },
  )
  dialog.addEventListener('pointercancel', reset, { signal })
  dialog.addEventListener('close', reset, { signal })
  dialog.addEventListener(
    'click',
    (e) => {
      const same = pointer !== undefined && (!('pointerId' in e) || pointer === e.pointerId)
      reset()
      if (same && e.target === dialog) close()
    },
    { signal },
  )
}
