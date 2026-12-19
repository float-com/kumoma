import { Copy, Mail } from 'lucide-react'
import type { Project } from '../../config/projects'
import { copyText, unlock } from '../../lib/feedback'

export function CopyValue({
  text,
  label,
  email = false,
}: {
  text: string
  label: string
  email?: boolean
}) {
  return (
    <button
      className="copy-val"
      title={text}
      aria-label={`复制${label} ${text}`}
      onClick={async (e) => {
        const success = await copyText(text, label, e.currentTarget.querySelector('code')!)
        if (success && (email || label === '体验账号')) unlock('signal')
      }}
    >
      {email && <Mail size={17} />}
      <span>{label}</span>
      <code>{text}</code>
      <Copy size={15} />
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
