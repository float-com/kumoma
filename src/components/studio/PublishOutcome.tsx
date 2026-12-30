import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowUpRight, BookOpen, Check, Copy, FilePenLine, Library, Lock, PencilLine } from 'lucide-react'
import type { Article } from '../../lib/api'
import { readUrl } from '../../lib/articles'
import { copyText } from '../../lib/feedback'
import { articleColumns, statusLabels } from '../../lib/studioSnapshots'

export function VisibilityChange({
  status,
  busy,
  cancel,
  confirm,
  overwrite = false,
}: {
  status: 'private' | 'draft'
  busy: boolean
  cancel: () => void
  confirm: () => void
  overwrite?: boolean
}) {
  const privatePost = status === 'private'
  const back = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => back.current?.focus(), [])
  return (
    <section className="publish-outcome change-visibility" aria-labelledby="change-heading">
      <div className="publish-mark" aria-hidden>
        {privatePost ? <Lock /> : <FilePenLine />}
      </div>
      <h3 id="change-heading">{privatePost ? '确认转为仅自己可见？' : '确认转为草稿？'}</h3>
      <p>
        {overwrite && '本机内容将覆盖刚刚核对的服务端版本。'}
        切换后将立即从公开列表、搜索与 RSS 订阅中隐藏，
        {privatePost ? '仅登录后可预览。' : '你可以回到写作台继续编辑，再次发布后才会公开。'}
      </p>
      <div className="outcome-actions">
        <button
          type="button"
          className="btn outline"
          ref={back}
          data-initial
          disabled={busy}
          onClick={cancel}
        >
          取消返回
        </button>
        <button type="button" className="btn primary cut" disabled={busy} onClick={confirm}>
          {busy ? '正在保存…' : '确认切换'}
        </button>
      </div>
    </section>
  )
}

export function PublishComplete({
  post,
  updated,
  library,
  edit,
}: {
  post: Article
  updated: boolean
  library: () => void
  edit: () => void
}) {
  const { status, slug } = post
  const columns = articleColumns(post.columns, post.category)
  const heading =
    status === 'published'
      ? updated
        ? '文章已更新发布'
        : '文章已公开发布'
      : status === 'private'
        ? '已设为仅自己可见'
        : '已保存为草稿'
  const path = readUrl(slug) + (status === 'private' ? '&preview=studio' : '')
  const url = new URL(path, window.location.origin).href
  const link = useRef<HTMLElement>(null)
  const title = useRef<HTMLHeadingElement>(null)
  const [copy, setCopy] = useState('')
  useLayoutEffect(() => title.current?.focus({ preventScroll: true }), [])
  async function copyLink() {
    if (!link.current) return
    const ok = await copyText(url, '文章链接', link.current)
    setCopy(ok ? '文章链接已复制' : '已选中网址，请手动复制')
  }

  return (
    <section
      className="publish-outcome publish-receipt"
      data-status={status}
      aria-labelledby="receipt-heading"
    >
      <div className="publish-mark" aria-hidden>
        <Check strokeWidth={2.4} />
      </div>
      <h3 id="receipt-heading" ref={title} tabIndex={-1} data-initial>
        {heading}
      </h3>
      <div className="receipt-page">
        <div className="receipt-title">
          <b>{statusLabels[status]}</b>
          <strong>{post.title}</strong>
        </div>
        <p>
          <BookOpen size={15} aria-hidden />
          {columns.join(' · ') || '未分类'}
        </p>
        <div className="receipt-url">
          <span>
            {status === 'private'
              ? '管理员预览地址'
              : status === 'draft'
                ? '发布后网址 · 暂不可访问'
                : '文章网址'}
          </span>
          <code ref={link}>{decodeURI(url)}</code>
        </div>
      </div>
      <div className="outcome-actions">
        {status === 'published' && (
          <>
            <a href={path} className="btn primary cut" target="_blank" rel="noopener">
              立即查看文章 <ArrowUpRight size={16} aria-hidden />
            </a>
            <button type="button" className="btn outline" onClick={() => void copyLink()}>
              <Copy size={15} aria-hidden />
              复制文章链接
            </button>
          </>
        )}
        {/* 管理员验证只在当前标签页有效，不将凭证写入链接或传给新窗口。 */}
        {status === 'private' && (
          <a href={path} className="btn primary cut">
            管理员预览 <ArrowUpRight size={16} aria-hidden />
          </a>
        )}
        <button
          type="button"
          className={status === 'draft' ? 'btn primary cut' : 'btn outline'}
          onClick={library}
        >
          <Library size={15} aria-hidden />
          返回文章库
        </button>
        <button type="button" className="btn outline" onClick={edit}>
          <PencilLine size={15} aria-hidden />
          继续编辑
        </button>
      </div>
      {status === 'published' && <small role="status">{copy}</small>}
    </section>
  )
}
