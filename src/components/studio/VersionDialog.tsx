import { siteDateTime } from '../../lib/siteDate.ts'
import { useState } from 'react'
import { CloudDownload, Code2, Eye, FileWarning, Upload } from 'lucide-react'
import type { Article, PublishedPost } from '../../lib/api'
import { words } from '../../lib/articles'
import { changedLines } from '../../lib/studioSnapshots'
import Dialog from '../layout/Dialog'
import MarkdownView from '../blog/MarkdownView'

type Props = {
  server: PublishedPost
  local: Article
  version: string | null
  intent: Article['status']
  busy: boolean
  message: string
  error: string
  close: () => void
  pull: () => void
  settings: () => void
  switchIntent: () => void
  archived: boolean
  overwrite: () => void
}

function stamp(time: string | null) {
  return time ? siteDateTime(time) + '.' + time.slice(20, 23) : '尚未保存'
}

export default function VersionDialog({
  server,
  local,
  version,
  intent,
  busy,
  message,
  error,
  close,
  pull,
  settings,
  switchIntent,
  archived,
  overwrite,
}: Props) {
  const [mode, setMode] = useState<'hidden' | 'preview' | 'source'>('hidden')
  const diff = changedLines(local.content_md, server.content_md)
  return (
    <Dialog title="文章版本冲突" variant="version-dialog" close={close}>
      <div className="version-content">
        <p className="version-alert">
          <FileWarning size={18} />
          {message}
        </p>
        <div className="compare-stamps">
          <div>
            <b>本机上次保存 · {words(local.content_md)} 字</b>
            <time>{stamp(version)}</time>
          </div>
          <div>
            <b>服务端 · {words(server.content_md)} 字</b>
            <time>{stamp(server.updated_at)}</time>
          </div>
        </div>
        <p className="change-summary">
          {diff.local || diff.server
            ? `正文从第 ${diff.first} 行起有差异，变动范围覆盖本机 ${diff.local} 行、服务端 ${diff.server} 行。`
            : '两版正文相同，请核对文章信息。'}
        </p>
        <div className="version-tabs" role="group" aria-label="版本查看方式">
          <button
            type="button"
            data-initial
            aria-pressed={mode === 'preview'}
            onClick={() => setMode('preview')}
          >
            <Eye size={16} />
            查看服务端版本
          </button>
          <button type="button" aria-pressed={mode === 'source'} onClick={() => setMode('source')}>
            <Code2 size={16} />
            原文对照
          </button>
        </div>
        {mode !== 'hidden' && (
          <section className="server-reading" aria-label="服务端只读预览" data-preset={server.style_preset}>
            <small>
              服务端只读 · {server.status === 'published' ? '已发布' : '草稿'} · {stamp(server.updated_at)}
            </small>
            <h3>{server.title}</h3>
            <p>{server.summary || '暂无摘要'}</p>
            {mode === 'preview' ? (
              <MarkdownView text={server.content_md} preset={server.style_preset} />
            ) : (
              <div className="source-pair">
                <div>
                  <b>本机原文</b>
                  <pre>{local.content_md}</pre>
                </div>
                <div>
                  <b>服务端原文</b>
                  <pre>{server.content_md}</pre>
                </div>
              </div>
            )}
          </section>
        )}
        {error && <p role="alert">{error}</p>}
        <small>
          拉取后将替换本机编辑内容。覆盖会将本机版本{intent === 'draft' ? '保存为草稿' : '发布到站点'}。
        </small>
        <div className="version-actions">
          <button type="button" className="btn outline" disabled={busy} onClick={pull}>
            <CloudDownload size={16} />
            拉取服务端最新版
          </button>
          <button type="button" className="btn outline" disabled={busy} onClick={settings}>
            修改发布设置
          </button>
          {!archived && (
            <button type="button" className="btn outline" disabled={busy} onClick={switchIntent}>
              {intent === 'draft' ? '改为发布' : '改为草稿'}
            </button>
          )}
          <button type="button" className="btn primary cut" disabled={busy} onClick={overwrite}>
            <Upload size={16} />
            {intent === 'draft' ? '确认覆盖为草稿' : '确认覆盖并发布'}
          </button>
        </div>
      </div>
    </Dialog>
  )
}
