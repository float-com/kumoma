export function atmosphere(date: Date) {
  const hour = date.getHours()
  const month = date.getMonth() + 1
  return {
    daylight: hour < 5 || hour >= 19 ? 'night' : hour < 9 ? 'dawn' : hour < 17 ? 'day' : 'dusk',
    season: month < 3 || month === 12 ? 'winter' : month < 6 ? 'spring' : month < 9 ? 'summer' : 'autumn',
  }
}

// BaseLayout 的模块只执行一次，切页时 Astro 会替换根元素属性。
export function startAtmosphere() {
  let timer: number
  function sync() {
    clearTimeout(timer)
    const now = new Date()
    const { daylight, season } = atmosphere(now)
    const root = document.documentElement
    root.dataset.daylight = daylight
    root.dataset.season = season
    if (!document.hidden) {
      const next = new Date(now)
      next.setMinutes(60, 0, 0)
      timer = window.setTimeout(sync, next.getTime() - now.getTime())
    }
  }
  sync()
  document.addEventListener('astro:after-swap', sync)
  document.addEventListener('visibilitychange', () => (document.hidden ? clearTimeout(timer) : sync()))
}
