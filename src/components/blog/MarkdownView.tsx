import { useEffect, useRef } from 'react'
import type { Heading } from '../../lib/markdown'
import type { Preset } from '../../lib/api'

export default function MarkdownView({
  text,
  preset,
  headings,
}: {
  text: string
  preset: Preset
  headings?: (items: Heading[]) => void
}) {
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const controller = new AbortController()
    const timer = window.setTimeout(
      () => {
        void import('../../lib/markdown')
          .then(({ renderMarkdown }) => {
            if (controller.signal.aborted || !root.current) return
            const index = renderMarkdown(root.current, text, controller.signal, !!headings)
            headings?.(index)
          })
          .catch(() => {
            if (!controller.signal.aborted && root.current) {
              root.current.textContent = text
              headings?.([])
            }
          })
      },
      headings ? 0 : 180,
    )
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [text, preset, headings])
  return <div className="prose online-markdown" ref={root} data-zoom={headings ? '' : undefined} />
}
