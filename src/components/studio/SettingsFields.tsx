import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, Plus, Trash2, Upload } from 'lucide-react'
import { imageReferrerPolicy } from '../../lib/mediaPolicy'
import { validArticleUrl } from '../../lib/articles'
import type { Media } from '../../lib/api'
import { accept, type UploadKind, type VideoTicket } from './mediaUpload'
import type { Transfer } from './useSiteSettings'

export function replaceAt<T>(list: T[], index: number, item: T) {
  return list.map((old, i) => (i === index ? item : old))
}

export function reorder<T>(list: T[], index: number, offset: number) {
  const result = list.slice()
  result.splice(index + offset, 0, ...result.splice(index, 1))
  return result
}

export function urlIssue(url?: string | null) {
  return url && !validArticleUrl(url) ? '请填站内绝对路径或有效的 HTTP(S) 地址。' : ''
}

type FieldProps = {
  name: string
  label: string
  value?: string | null
  onChange: (value: string) => void
  required?: boolean
  max?: number
  multiline?: boolean
  placeholder?: string
  wide?: boolean
  type?: 'email' | 'text'
  list?: string
  issue?: string
}
export function Field({
  name,
  label,
  value,
  onChange,
  required,
  max = 2048,
  multiline,
  placeholder,
  wide,
  type,
  list,
  issue,
}: FieldProps) {
  const attrs = { name, required, value: value ?? '', placeholder, maxLength: max }
  const input = useRef<HTMLInputElement>(null)
  const textarea = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    const node = multiline ? textarea.current : input.current
    node?.setCustomValidity(issue || (required && !value?.trim() ? '请填写' + label : ''))
  }, [multiline, issue, required, value, label])
  return (
    <label className={wide || multiline ? 'desk-wide' : undefined}>
      <span>
        {label}
        {required && <em aria-hidden="true"> *</em>}
      </span>
      {multiline ? (
        <textarea {...attrs} ref={textarea} rows={3} onChange={(event) => onChange(event.target.value)} />
      ) : (
        <input
          {...attrs}
          ref={input}
          type={type ?? 'text'}
          list={list}
          autoComplete="off"
          onChange={(event) => onChange(event.target.value)}
        />
      )}
      {issue && <small className="settings-issue">{issue}</small>}
    </label>
  )
}

// 输入中保留末尾分隔符与空白；外部切换条目或重新加载时再同步展示值。
export function ListField({
  value,
  onChange,
  ...props
}: Omit<FieldProps, 'value' | 'onChange'> & {
  value: string[]
  onChange: (items: string[]) => void
}) {
  const multiline = !!props.multiline
  const joined = value.join(multiline ? '\n' : '，')
  const [input, setInput] = useState({ text: joined, normalized: joined })
  useEffect(() => {
    if (joined !== input.normalized) setInput({ text: joined, normalized: joined })
  }, [joined, input.normalized])
  return (
    <Field
      {...props}
      value={input.text}
      max={multiline ? 30030 : 1040}
      issue={
        value.length > 30 || value.some((item) => Array.from(item).length > (multiline ? 1000 : 32))
          ? '最多 30 项，每项不超过 ' + (multiline ? 1000 : 32) + ' 字。'
          : ''
      }
      placeholder={multiline ? '每行一条' : '用逗号或顿号分隔'}
      onChange={(text) => {
        const items = text
          .split(multiline ? /\r?\n/ : /[,，、]/)
          .map((item) => item.trim())
          .filter(Boolean)
        setInput({ text, normalized: items.join(multiline ? '\n' : '，') })
        onChange(items)
      }}
    />
  )
}

export function UploadField({
  transfer,
  name,
  label,
  kind,
  receive,
  maxFiles,
  hint,
}: {
  transfer: Transfer
  name: string
  label: string
  kind: UploadKind | 'attachment'
  receive: (items: Media[]) => void
  maxFiles?: number
  hint?: string
}) {
  // 仅当前作品的上传控件持有票据。续登保留，切换作品或退出时销毁，不缓存旧表单回调。
  const [pending, setPending] = useState<VideoTicket>()
  const [drag, setDrag] = useState(false)
  const current = transfer.active?.name === name ? transfer.active : undefined
  function select(files: FileList | null) {
    if (!files?.length || transfer.active) return
    if (files.length > (maxFiles ?? 1)) {
      transfer.warn(maxFiles == null ? '请一次选择一个文件。' : '还可添加 ' + maxFiles + ' 张截图。')
      return
    }
    const type =
      kind === 'attachment' ? (/\.(mp3|wav|ogg|m4a)$/i.test(files[0].name) ? 'audio' : 'original') : kind
    transfer.start(name, Array.from(files), type, receive, type === 'video' ? setPending : undefined)
  }
  const picker = (
    <label
      className="desk-upload"
      data-drag={drag}
      onDragOver={(e) => {
        e.preventDefault()
        setDrag(true)
      }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => {
        e.preventDefault()
        setDrag(false)
        if (!e.currentTarget.querySelector('input')?.matches(':disabled')) select(e.dataTransfer.files)
      }}
    >
      <input
        type="file"
        name={name + '_upload'}
        aria-label={label}
        multiple={maxFiles != null}
        disabled={maxFiles === 0}
        accept={kind === 'attachment' ? accept.original + ',' + accept.audio : accept[kind]}
        onChange={(e) => {
          select(e.currentTarget.files)
          e.currentTarget.value = ''
        }}
      />
      <span>
        <Upload size={16} />
        {label}
      </span>
      <small>{current ? '正在上传 ' + current.file : hint || '拖入或点击选择'}</small>
      {current?.progress != null && (
        <span>
          <progress aria-label={label + '进度'} max={100} value={current.progress} />
          {current.progress}%
        </span>
      )}
    </label>
  )
  if (!pending || transfer.active) return picker
  return (
    <>
      {picker}
      <button type="button" className="more" onClick={() => transfer.retryVideo(pending, receive, setPending)}>
        重试确认
      </button>
      <small>「{pending.filename}」已传完，请在离开当前作品前完成确认。</small>
    </>
  )
}

export function PictureField({
  transfer,
  name,
  label,
  value,
  onChange,
  required,
}: {
  transfer: Transfer
  name: string
  label: string
  value?: string | null
  onChange: (value: string) => void
  required?: boolean
}) {
  return (
    <div className="desk-picture desk-wide">
      {value && validArticleUrl(value) && (
        <img src={value} alt={label + '预览'} loading="lazy" referrerPolicy={imageReferrerPolicy(value)} />
      )}
      <Field
        name={name}
        label={label + '地址'}
        value={value}
        onChange={onChange}
        required={required}
        placeholder="/uploads/… 或 https://"
        issue={urlIssue(value)}
      />
      <UploadField
        transfer={transfer}
        kind="image"
        name={name}
        label={'上传' + label}
        receive={([image]) => onChange(image.url)}
      />
    </div>
  )
}

export function RowTools({
  index,
  count,
  move,
  remove,
  label,
  moveDisabled = false,
  warning = '',
}: {
  index: number
  count: number
  move: (offset: number) => void
  remove: () => void
  label: string
  moveDisabled?: boolean
  warning?: string
}) {
  return (
    <div className="desk-row-tools">
      <button
        type="button"
        title="上移"
        aria-label={'上移' + label}
        disabled={moveDisabled || index === 0}
        onClick={() => move(-1)}
      >
        <ArrowUp size={16} />
      </button>
      <button
        type="button"
        title="下移"
        aria-label={'下移' + label}
        disabled={moveDisabled || index === count - 1}
        onClick={() => move(1)}
      >
        <ArrowDown size={16} />
      </button>
      <button
        type="button"
        title="删除"
        aria-label={'删除' + label}
        onClick={() => {
          if (confirm('确认移除“' + label + '”？保存后生效，已上传文件会保留。' + warning)) remove()
        }}
      >
        <Trash2 size={15} />
      </button>
    </div>
  )
}

// 身份跟随行对象移动。不可变更新时显式继承旧身份，不向提交的数据写入辅助字段。
const rowKeys = new WeakMap<object, number>()
let sequence = 0
function rowKey(item: object) {
  if (!rowKeys.has(item)) rowKeys.set(item, ++sequence)
  return rowKeys.get(item)!
}

export function Rows<T extends object>({
  title,
  items,
  change,
  empty,
  limit,
  children,
}: {
  title: string
  items: T[]
  change: (items: T[]) => void
  empty: T
  limit: number
  children: (item: T, i: number, update: (next: T) => void) => ReactNode
}) {
  return (
    <div className="desk-rows desk-wide">
      {items.map((item, i) => (
        <div key={rowKey(item)} className="desk-record">
          <div className="desk-split">
            <strong>
              {title} {i + 1}
            </strong>
            <RowTools
              label={title + ' ' + (i + 1)}
              index={i}
              count={items.length}
              move={(offset) => change(reorder(items, i, offset))}
              remove={() => change(items.filter((_, index) => index !== i))}
            />
          </div>
          <div className="desk-fields">
            {children(item, i, (next) => {
              rowKeys.set(next, rowKey(item))
              change(replaceAt(items, i, next))
            })}
          </div>
        </div>
      ))}
      <button
        type="button"
        className="more"
        disabled={items.length >= limit}
        onClick={() => change([...items, structuredClone(empty)])}
      >
        <Plus size={16} />
        添加{title}
      </button>
    </div>
  )
}
