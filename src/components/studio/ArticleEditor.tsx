import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Preset } from '../../lib/api'
import type { StudioView } from '../../lib/scrollSync'
import { useArticleDraft, type EditorProps } from './useArticleDraft'
import { parseTags } from '../../lib/studioSnapshots'
import ArticleLibrary from './ArticleLibrary'
import EditorWorkspace from './EditorWorkspace'
import PublishDialog from './PublishDialog'
import VersionDialog from './VersionDialog'

export default function ArticleEditor(props: EditorProps & { setDialogDirty: (dirty: boolean) => void }) {
  const [canvas, setCanvas] = useState<StudioView | null>(null)
  const [previewStyle, setPreviewStyle] = useState<Preset>()
  const [publishing, setPublishing] = useState(false)
  const opener = useRef<HTMLElement | null>(null)
  const { active, token, navigating } = props
  const model = useArticleDraft({
    ...props,
    active: active && !!canvas,
    settingsOpen: publishing,
    onImported: () => setCanvas('split'),
  })
  const {
    edit,
    leave,
    save,
    draft,
    published,
    conflict,
    comparing,
    setComparing,
    busy,
    message,
    setMessage,
  } = model
  const writing = !!canvas && active

  useLayoutEffect(() => {
    if (!writing) return
    const root = document.documentElement
    root.dataset.studioFocus = 'true'
    const clear = () => {
      delete root.dataset.studioFocus
    }
    document.addEventListener('astro:before-swap', clear)
    return () => {
      clear()
      document.removeEventListener('astro:before-swap', clear)
    }
  }, [writing])
  useEffect(() => {
    if (!writing) return
    function shortcut(e: KeyboardEvent) {
      if (e.isComposing || (!e.ctrlKey && !e.metaKey) || e.key.toLowerCase() !== 's') return
      e.preventDefault()
      if (!navigating && !e.repeat && !document.querySelector('dialog[open]'))
        void save(published ? 'published' : 'draft')
    }
    window.addEventListener('keydown', shortcut, true)
    return () => window.removeEventListener('keydown', shortcut, true)
  }, [writing, published, save, navigating])
  useEffect(() => {
    if (comparing || model.missing) setPublishing(false)
  }, [comparing, model.missing])

  async function open(slug: string, preview = false) {
    if (!canvas) opener.current = document.activeElement as HTMLElement
    if (await edit(slug)) setCanvas(preview ? 'preview' : 'split')
  }
  function back() {
    if (!leave()) return
    setCanvas(null)
    requestAnimationFrame(() => opener.current?.focus({ preventScroll: true }))
  }
  function publish() {
    setComparing(false)
    setMessage('')
    setPreviewStyle(undefined)
    setPublishing(true)
  }

  return (
    <>
      <div hidden={!!canvas}>
        <ArticleLibrary model={model} open={open} />
      </div>
      {canvas && (
        <EditorWorkspace
          model={model}
          token={token}
          active={active}
          initialView={canvas}
          open={open}
          back={back}
          publish={publish}
          preset={publishing && previewStyle ? previewStyle : draft.style_preset}
        />
      )}
      {canvas && publishing && !comparing && !model.missing && (
        <PublishDialog
          setDialogDirty={props.setDialogDirty}
          suspended={!writing || navigating}
          previewStyle={setPreviewStyle}
          model={model}
          token={token}
          close={() => setPublishing(false)}
        />
      )}
      {writing && !navigating && conflict && comparing && (
        <VersionDialog
          key={conflict.server.updated_at}
          server={conflict.server}
          local={{ ...draft, tags: parseTags(model.tags) }}
          intent={conflict.intent}
          version={model.version}
          message={conflict.message}
          error={message}
          busy={!!busy}
          close={() => setComparing(false)}
          pull={model.pull}
          settings={publish}
          switchIntent={() => void save(conflict.intent === 'draft' ? 'published' : 'draft')}
          archived={model.archived}
          overwrite={() => void save(conflict.intent, 'overwrite')}
        />
      )}
    </>
  )
}
