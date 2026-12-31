import { useRef, useState } from 'react'
import { ArrowUpRight, RefreshCw, Save } from 'lucide-react'
import { defaultResume, type ResumeData, type WorksData, type AssetsData } from '../../lib/showcase'
import { siteDateTime } from '../../lib/siteDate'
import { isPersonal } from '../../config/mode'
import type { SettingsProps } from './studioTabs'
import { useSiteSettings } from './useSiteSettings'
import CatalogDesk from './CatalogDesk'
import ResumeDesk from './ResumeDesk'
import '../../styles/studio-content.css'

const sections = {
  works: { label: '作品集', url: '/works/' },
  assets: { label: '素材库', url: '/assets/' },
  resume: { label: '简历', url: '/resume/' },
}
type Settings = WorksData | AssetsData | ResumeData
export default function SettingsDesk(props: SettingsProps) {
  const { section } = props
  const { label, url } = sections[section]
  const state = useSiteSettings<Settings>(props, () => {
    if (section === 'resume') return defaultResume()
    if (section === 'works')
      return { items: [], hidden_static_slugs: [], featured_slug: '', secondary_slug: '' }
    return { items: [], hidden_static_ids: [] }
  })
  const { value, dirty, job, edit, transfer, error, message, conflict } = state
  const [editor, setEditor] = useState<number | null>(null)
  const form = useRef<HTMLFormElement>(null)
  function openEditor(index: number | null) {
    setEditor(index)
    form.current?.scrollIntoView({ block: 'start', behavior: 'instant' })
  }
  async function save(reset = false) {
    if (!reset && !form.current?.reportValidity()) return
    if (await state.save(reset)) openEditor(null)
  }
  return (
    <form
      className="settings-desk"
      ref={form}
      onSubmit={(e) => e.preventDefault()}
      onInvalidCapture={(e) => {
        const panel = (e.target as HTMLElement).closest('details')
        if (panel) panel.open = true
      }}
    >
      <div className="settings-top panel">
        <div>
          <h2>{section === 'resume' ? '在线简历' : label}</h2>
          <p>
            {dirty
              ? '有未保存的更改'
              : !value
                ? '尚未载入'
                : state.configured
                  ? '线上版本 · ' + siteDateTime(state.version || '')
                  : isPersonal ? '尚未发布' : '正在使用默认示例'}
          </p>
        </div>
        <div className="settings-actions">
          <a className="more" href={url} target="_blank" rel="noopener">
            {section === 'resume' ? '新标签打开在线简历' : '查看' + label}
            <ArrowUpRight size={15} />
          </a>
          {section === 'resume' && (
            <button
              className="more"
              type="button"
              disabled={!value || !!job || conflict}
              onClick={() => void save(true)}
            >
              {isPersonal ? '清空在线简历' : '还原为默认示例'}
            </button>
          )}
          <button
            className="btn primary cut"
            type="button"
            disabled={!value || !!job || conflict}
            onClick={() => void save()}
          >
            <Save size={15} />
            {job === 'save' ? '正在保存…' : '保存' + label}
          </button>
        </div>
      </div>
      {(error || conflict || job === 'load' || message || job === 'upload') && (
        <div className="settings-message" role={error || conflict ? 'alert' : 'status'}>
          {conflict
            ? '其他窗口已经更新这份配置。本机输入已保留，请复制需要的改动后读取最新版。'
            : error || (job === 'load' ? '正在读取…' : job === 'upload' ? '文件上传中，请稍候。' : message)}
          {(conflict || (error && !value)) && (
            <button
              type="button"
              className="more"
              disabled={!!job}
              onClick={async () => {
                if (await state.load()) openEditor(null)
              }}
            >
              <RefreshCw size={15} />
              读取最新版
            </button>
          )}
        </div>
      )}
      {value && (
        <fieldset className="settings-body" disabled={!!job}>
          {'pdf_url' in value ? (
            <ResumeDesk value={value} edit={edit} transfer={transfer} token={props.token} />
          ) : (
            <CatalogDesk
              value={value}
              original={state.original && 'featured_slug' in state.original ? state.original : undefined}
              edit={edit}
              transfer={transfer}
              editor={editor}
              open={openEditor}
            />
          )}
        </fieldset>
      )}
    </form>
  )
}
