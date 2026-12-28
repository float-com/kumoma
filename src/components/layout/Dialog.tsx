import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { bindBackdrop } from '../../lib/backdrop'
import { unlock } from '../../lib/feedback'
import { X } from 'lucide-react'
import { motion, useReducedMotion } from 'framer-motion'

// 原生 dialog 负责焦点约束、Esc 和关闭后的焦点恢复。
export default function Dialog({
  title,
  children,
  close,
  variant = '',
  suspended = false,
  locked = false,
}: {
  title: string
  children: ReactNode
  close: () => void
  variant?: string
  suspended?: boolean
  locked?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const reduce = useReducedMotion()
  const onClose = useRef(close)
  useLayoutEffect(() => {
    onClose.current = () => {
      if (!locked) close()
    }
  }, [close, locked])
  // 在 React 移除节点之前调用原生 close()，让浏览器把焦点还给打开弹窗的控件。
  useLayoutEffect(() => {
    if (suspended) return
    const dialog = ref.current!
    const controller = new AbortController()
    bindBackdrop(dialog, () => onClose.current(), controller.signal)
    dialog.showModal()
    document.dispatchEvent(new Event('kumoma:dialog'))
    if (variant === 'lightbox' || variant === 'console-modal') unlock('light')
    dialog.querySelector<HTMLElement>('[data-initial]')?.focus()
    return () => {
      controller.abort()
      dialog.close()
      document.dispatchEvent(new Event('kumoma:dialog'))
    }
  }, [variant, suspended])
  const showMusic = !variant.includes('publish') && !variant.includes('version')
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className={`modal ${variant}`}
      onCancel={(event) => {
        event.preventDefault()
        onClose.current()
      }}
    >
      <motion.div
        initial={reduce ? false : { scale: 0.98, y: 8 }}
        animate={{ scale: 1, y: 0 }}
        transition={{ duration: 0.18 }}
      >
        <div className="modal-title">
          <h2>{title}</h2>
          {showMusic && <div className="modal-music" />}
          <button type="button" className="icon-button" aria-label="关闭弹窗" disabled={locked} onClick={close}>
            <X size={21} />
          </button>
        </div>
        {children}
      </motion.div>
    </dialog>
  )
}
