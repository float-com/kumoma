import { useEffect, useRef, type ReactNode } from 'react'
import { unlock } from '../../lib/feedback'
import { X } from 'lucide-react'
import { motion, useReducedMotion } from 'framer-motion'

// 原生 dialog 负责焦点约束、Esc 和关闭后的焦点恢复。
export default function Dialog({
  title,
  children,
  close,
  variant = '',
}: {
  title: string
  children: ReactNode
  close: () => void
  variant?: string
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const reduce = useReducedMotion()
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    document.dispatchEvent(new Event('kumoma:dialog'))
    if (variant === 'lightbox' || variant === 'console-modal') unlock('light')
    dialog.querySelector<HTMLElement>('[data-initial]')?.focus()
    return () => {
      dialog.close()
      document.dispatchEvent(new Event('kumoma:dialog'))
    }
  }, [variant])
  const showMusic = !variant.includes('publish') && !variant.includes('version')
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className={`modal ${variant}`}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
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
          <button className="icon-button" aria-label="关闭弹窗" onClick={close}>
            <X size={21} />
          </button>
        </div>
        {children}
      </motion.div>
    </dialog>
  )
}
