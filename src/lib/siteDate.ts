type DateSource = string | Date | number
const dayOnly = /^\d{4}-\d{2}-\d{2}$/
const siteOffset = 8 * 60 * 60 * 1000

// 无时区的旧稿时间按站点 UTC+8 解释。有明确偏移的时间保留原时间点。
export function siteInstant(value: DateSource) {
  if (typeof value === 'string' && /^\d{4}-\d\d-\d\d[T ]\d\d:\d\d(?::\d\d(?:\.\d+)?)?$/.test(value))
    return new Date(value.replace(' ', 'T') + '+08:00')
  return new Date(value)
}

// 仅供界面格式化。存储、排序、RSS 都直接使用原始时间点，不保存平移后的 Date。
export function siteDateTime(value: DateSource) {
  if (typeof value === 'string' && dayOnly.test(value)) return value
  const time = siteInstant(value).getTime()
  if (!Number.isFinite(time)) return '—'
  return new Date(time + siteOffset).toISOString().slice(0, 19).replace('T', ' ')
}

export function siteDate(value: DateSource) {
  return siteDateTime(value).slice(0, 10)
}
