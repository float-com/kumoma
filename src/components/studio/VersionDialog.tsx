import { siteDateTime } from '../../lib/siteDate.ts'
import { useState } from 'react'
import { CloudDownload, Code2, Eye, FileWarning, Upload } from 'lucide-react'
import { presets, type Article, type PublishedPost } from '../../lib/api'
import { words } from '../../lib/articles'
import { changedLines, statusLabels } from '../../lib/studioSnapshots'
import Dialog from '../layout/Dialog'
import MarkdownView from '../blog/MarkdownView'
import { VisibilityChange } from './PublishOutcome'

type Props = {
  server: PublishedPost
  local: Article
  published: boolean
  version: string | null
  intent: Article['status']
  busy: boolean
  message: string
  error: string
  close: () => void
  pull: () => void
  settings: () => void
  switchIntent: (status: Article['status']) => void
  archived: boolean
  overwrite: (confirmed: boolean) => Promise<void>
}

function stamp(time: string | null) {
  return time ? siteDateTime(time) + '.' + time.slice(20, 23) : '尚未保存'
}

function metadata(post: Article) {
  return {
    标题: post.title,
    网址路径: post.slug,
    发布状态: statusLabels[post.status],
    分类: post.category,
    专栏: post.columns?.join('、'),
    标签: post.tags.join('、'),
    摘要: post.summary,
    系列: post.series,
    篇序: post.series_order,
    样式: presets[post.style_preset],
    封面: post.cover,
    关联作品: post.related_projects.join('、'),
    迁移来源: post.migrated_from,
    来源标识: [post.source_platform, post.source_id].filter(Boolean).join(' / '),
    原文链接: post.original_url,
  }
}

const targets = {
  draft: ['保存为草稿', '改为草稿', '确认覆盖为草稿'],
  private: ['设为仅自己可见', '改为仅自己可见', '确认覆盖为仅自己可见'],
  published: ['发布到站点', '改为发布', '确认覆盖并发布'],
}

export default function VersionDialog({
  server,
  local,
  published,
  version,
  intent = local.status,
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
  const [checking, setChecking] = useState(false)
  const demotion = intent !== 'published' && (published || server.status === 'published')
  if (checking && demotion) {
    const cancel = () => setChecking(false)
    return (
      <Dialog title="确认覆盖与切换" variant="version-dialog" close={cancel} locked={busy}>
        <VisibilityChange
          status={intent}
          busy={busy}
          cancel={cancel}
          overwrite
          confirm={() => void overwrite(true).finally(cancel)}
        />
      </Dialog>
    )
  }
  const diff = changedLines(local.content_md, server.content_md)
  const left = metadata(local)
  const right = metadata(server)
  const changes = (Object.keys(left) as (keyof typeof left)[]).filter((key) => left[key] !== right[key])
  return (
    <Dialog title="文章版本冲突" variant="version-dialog" close={close} locked={busy}>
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
        {!!changes.length && (
          <table className="metadata-diff" aria-label="文章信息差异">
            <thead>
              <tr>
                <th>字段</th>
                <th>本机</th>
                <th>服务端</th>
              </tr>
            </thead>
            <tbody>
              {changes.map((key) => (
                <tr key={key}>
                  <th scope="row">{key}</th>
                  <td>{left[key] || '未填写'}</td>
                  <td>{right[key] || '未填写'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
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
              服务端只读 · {statusLabels[server.status]} · {stamp(server.updated_at)}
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
        <small>拉取后将替换本机编辑内容。覆盖会将本机版本{targets[intent][0]}。</small>
        <div className="version-actions">
          <button type="button" className="btn outline" disabled={busy} onClick={pull}>
            <CloudDownload size={16} />
            拉取服务端最新版
          </button>
          <button type="button" className="btn outline" disabled={busy} onClick={settings}>
            修改发布设置
          </button>
          {!archived && (Object.keys(targets) as Article['status'][]).filter((key) => key !== intent).map((key) => (
            <button type="button" className="btn outline" key={key} disabled={busy} onClick={() => switchIntent(key)}>
              {targets[key][1]}
            </button>
          ))}
          <button
            type="button"
            className="btn primary cut"
            disabled={busy}
            onClick={() => (demotion ? setChecking(true) : void overwrite(false))}
          >
            <Upload size={16} />
            {targets[intent][2]}
          </button>
        </div>
      </div>
    </Dialog>
  )
}
