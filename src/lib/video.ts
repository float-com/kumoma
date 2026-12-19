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

export function bilibiliPlayer(bvid?: string) {
  if (!bvid || !/^BV[0-9A-Za-z]+$/.test(bvid)) return undefined
  return 'https://player.bilibili.com/player.html?bvid=' + bvid + '&page=1&autoplay=0&danmaku=0'
}
