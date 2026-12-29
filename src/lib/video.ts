export function localVideo(source?: string) {
  if (!source || !/^\/(?!\/)[\p{L}\p{N}_. /-]+\.(?:mp4|webm)$/iu.test(source)) return undefined
  if (
    source
      .slice(1)
      .split('/')
      .some((part) => !part.trim() || /^\.\.?$/.test(part.trim()))
  )
    return undefined
  return source
}

export function playableVideo(source?: string) {
  if (!source || /[\s\\\x00-\x1f\x7f]/u.test(source)) return
  const local = /^\/(?:videos|uploads)\//.test(source)
  const host = /^https:\/\/([^/?#]+)\//i.exec(source)?.[1]
  if (!local && (!host || /[@%]/.test(host) || host.endsWith(':'))) return
  try {
    const path = source.replace(/^https:\/\/[^/?#]+/i, '').split(/[?#]/, 1)[0]
    if (!/\.(mp4|webm)$/i.test(path)) return
    const decoded = decodeURIComponent(path)
    if (
      /[\\\x00-\x1f\x7f]/u.test(decodeURIComponent(source)) ||
      /\s/u.test(decoded) ||
      decoded
        .slice(1)
        .split('/')
        .some((part) => !part || part === '.' || part === '..')
    )
      return
    if (!local && new URL(source).port === '0') return
    return source
  } catch {
    return
  }
}

export function bilibiliPlayer(bvid?: string) {
  if (!bvid || !/^BV[0-9A-Za-z]+$/.test(bvid)) return undefined
  return 'https://player.bilibili.com/player.html?bvid=' + bvid + '&page=1&autoplay=0&danmaku=0'
}
