import { Check, Copy, Mail } from 'lucide-react'
import { useState } from 'react'
import type { Project } from '../../config/projects'

export function CopyValue({
  text,
  label,
  email = false,
}: {
  text: string
  label: string
  email?: boolean
}) {
  const [status, setStatus] = useState('')
  return (
    <button
      className="copy-val"
      title={text}
      aria-label={`复制${label} ${status || text}`}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text)
          setStatus('已复制')
        } catch {
          setStatus('请手动复制')
          window.prompt(`请复制${label}`, text)
        }
        setTimeout(() => setStatus(''), 1800)
      }}
    >
      {email && <Mail size={17} />}
      <span>{label}</span>
      <code aria-live="polite">{status || text}</code>
      {status === '已复制' ? <Check size={15} /> : <Copy size={15} />}
    </button>
  )
}

export default function CredentialsCopy({
  credentials,
}: {
  credentials: NonNullable<Project['demoCredentials']>
}) {
  return (
    <div className="credentials">
      <CopyValue label="体验账号" text={credentials.username} />
      <CopyValue label="体验密码" text={credentials.password} />
    </div>
  )
}
