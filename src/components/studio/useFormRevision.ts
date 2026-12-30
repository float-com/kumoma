import { useLayoutEffect, useRef } from 'react'

// 401 会先隐藏工作区，重新登录后才换 token。立即让旧回包失效，不中断已经发出的写入。
export function useSessionGuard(token: string, onRenew?: () => void) {
  const epoch = useRef(0)
  const previous = useRef(token)
  useLayoutEffect(() => {
    if (previous.current !== token) onRenew?.()
    previous.current = token
    const expire = (event: Event) => {
      if ((event as CustomEvent<{ token: string }>).detail?.token === token) epoch.current++
    }
    if (typeof document !== 'undefined') document.addEventListener('kumoma:auth-expired', expire)
    return () => {
      epoch.current++
      if (typeof document !== 'undefined') document.removeEventListener('kumoma:auth-expired', expire)
    }
  }, [token])
  return () => {
    const sent = epoch.current
    return () => sent === epoch.current
  }
}

// 同一会话的同一表单在发送后没有被再次编辑，才可重置输入和离页保护。
export function useFormRevision(token: string, setDirty: (dirty: boolean) => void, onRenew?: () => void) {
  const revision = useRef(0)
  const session = useSessionGuard(token, onRenew)

  function changed() {
    revision.current++
    setDirty(true)
  }
  function checkpoint() {
    const sent = revision.current
    const current = session()
    return () => current() && sent === revision.current
  }
  return { changed, checkpoint, session }
}
