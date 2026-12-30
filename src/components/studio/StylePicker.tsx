import { Check } from 'lucide-react'
import { presets, type Preset } from '../../lib/api'

const descriptions: Record<Preset, string> = {
  paper: '柔和纸色，适合长文',
  night: '书卷双框，典雅长文',
  hud: '青瓷网格，适合技术笔记',
  journal: '横线底纹，记录日常',
}
export default function StylePicker({
  value,
  onChange,
  compact = false,
  disabled = false,
}: {
  value: Preset
  onChange: (preset: Preset) => void
  compact?: boolean
  disabled?: boolean
}) {
  return (
    <div
      className={'style-picker' + (compact ? ' compact-picker' : '')}
      role="group"
      aria-label="文章背景风格"
    >
      {(Object.keys(presets) as Preset[]).map((key) => (
        <button
          key={key}
          type="button"
          disabled={disabled}
          data-style={key}
          aria-pressed={key === value}
          aria-label={presets[key]}
          title={descriptions[key]}
          onClick={() => onChange(key)}
        >
          <i aria-hidden="true">
            <b />
            <b />
            <b />
          </i>
          <span>
            {presets[key]}
            {!compact && <small>{descriptions[key]}</small>}
          </span>
          {key === value && <Check size={15} />}
        </button>
      ))}
    </div>
  )
}
