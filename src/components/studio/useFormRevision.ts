import { useLayoutEffect, useRef } from 'react'

// 同一会话的同一表单在发送后没有被再次编辑，才可重置输入和离页保护。
export function useFormRevision(token: string, setDirty: (dirty: boolean) => void) {
  const revision = useRef(0)
  useLayoutEffect(() => {
    return () => {
      revision.current++
    }
  }, [token])

  function changed() {
    revision.current++
    setDirty(true)
  }
  function checkpoint() {
    const sent = revision.current
    return () => sent === revision.current
  }
  return { changed, checkpoint }
}
