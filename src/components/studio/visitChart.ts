import type { DailyVisits } from '../../lib/api'

export function comparison(value: number, prior: number) {
  if (value === prior) return '持平'
  if (!prior) return '新增'
  const percent = Math.abs((value - prior) / prior) * 100
  return (value > prior ? '↑ ' : '↓ ') + (percent < 0.1 ? '<0.1' : Number(percent.toFixed(1))) + '%'
}

export function volume(bytes: number) {
  if (bytes < 1024) return bytes + ' B'
  const unit = bytes < 1024 ** 2 ? 1 : bytes < 1024 ** 3 ? 2 : 3
  return (bytes / 1024 ** unit).toFixed(1) + [' B', ' KB', ' MB', ' GB'][unit]
}

export function chartPoints(daily: DailyVisits[], width: number) {
  const peak = Math.max(0, ...daily.map((d) => d.views))
  const step = (width - 36) / Math.max(daily.length - 1, 1)
  const points = daily.map(({ day, views }, i) => ({
    day,
    views,
    x: 18 + i * step,
    y: 171 - 144 * (views / Math.max(1, peak)),
    label:
      day +
      ' 周' +
      '日一二三四五六'[new Date(day + 'T00:00:00Z').getUTCDay()] +
      ' · ' +
      views.toLocaleString('zh-CN') +
      ' 次访问',
  }))
  // 两端水平切线让曲线单调过渡，避免零点附近下穿基线或超出峰值。
  const line = points
    .map(({ x, y }, i) => {
      if (!i) return 'M' + x + ' ' + y
      const mid = x - step / 2
      return 'C' + mid + ' ' + points[i - 1].y + ' ' + mid + ' ' + y + ' ' + x + ' ' + y
    })
    .join(' ')
  return { peak, peakIndex: points.findIndex((p) => p.views === peak), points, line, step }
}
