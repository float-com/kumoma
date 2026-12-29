export type SettingKey = 'works' | 'assets' | 'resume'
export type Changes = {
  article: boolean
  note: boolean
  now: boolean
  works: boolean
  assets: boolean
  resume: boolean
  columns: boolean
  uploading: boolean
  saving: boolean
}

export function unsavedChanges(changes: Changes) {
  return Object.values(changes).some(Boolean)
}

// 文章与微动态表单保留挂载。其余面板会因切换卸载，必须在变更标签前确认。
export function confirmSwitch(changes: Changes) {
  if (changes.saving) return false
  if (changes.uploading) return confirm('文件仍在上传，切换后会中止上传并放弃本页未保存的更改。确定切换？')
  const labels = { works: '作品集', assets: '素材库', resume: '简历', now: '近况', columns: '专栏书架' }
  for (const key of Object.keys(labels) as (keyof typeof labels)[]) {
    if (changes[key]) return confirm(labels[key] + '尚未保存，确定放弃更改并切换？')
  }
  if (changes.note || changes.article) return confirm('有内容尚未保存，切换后会在本次会话中保留。确定切换？')
  return true
}

export type SettingsProps<K extends SettingKey | 'columns' = SettingKey> = {
  section: K
  token: string
  setDirty: (dirty: boolean) => void
  setUploading: (uploading: boolean) => void
  setSaving: (saving: boolean) => void
}
