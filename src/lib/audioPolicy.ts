export const expandedQuery = '(min-width: 1200px) and (min-height: 720px) and (hover: hover) and (pointer: fine)'

type Box = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>

// 不读取挪动后的坐标。两种尺寸共用固定的右、左、上停靠次序，预留唱片外圈的触摸范围。
export function audioDock(
  controls: Box[],
  panel: Pick<DOMRect, 'width' | 'height'>,
  area: Box,
) {
  const top = area.bottom - panel.height
  const blocked = (left: number) => controls.some((rect) =>
    rect.right > rect.left && rect.bottom > rect.top &&
    rect.left < left + panel.width + 8 && rect.right > left - 8 &&
    rect.top < area.bottom + 8 && rect.bottom > top - 8,
  )
  if (!blocked(area.right - panel.width)) return { dock: 'right', offset: 0 }
  if (!blocked(area.left)) return { dock: 'left', offset: 0 }
  // 上移后仍要避开写作台的退出等按钮。从右向左找第一个能完整放下胶囊的位置。
  let right = area.right
  const above = controls.filter((r) => r.right > r.left && r.bottom > r.top &&
    r.bottom > area.top - 8 && r.top < area.top + panel.height + 8)
  for (const rect of above.sort((a, b) => b.right - a.right)) {
    if (rect.right > right - panel.width - 8 && rect.left < right + 8) right = rect.left - 8
  }
  return { dock: 'raised', offset: right - panel.width >= area.left ? area.right - right : 0 }
}

export function isResumePath(pathname: string) {
  return /^\/resume(?:\/(?:index\.html)?)?$/.test(pathname.split(/[?#]/, 1)[0])
}

export function isStudioPath(pathname: string) {
  return /^\/studio(?:\/(?:index\.html)?)?$/.test(pathname.split(/[?#]/, 1)[0])
}

// 路由静默和用户主动关停分开处理，简历不改写本次会话的音乐偏好。
export function audioPolicy(pathname: string, compactViewport: boolean, autoConsumed: boolean) {
  const quiet = isResumePath(pathname)
  const home = /^\/(?:index\.html)?$/.test(pathname.split(/[?#]/, 1)[0])
  return { quiet, compact: !home || compactViewport, automatic: !quiet && !autoConsumed }
}

// 简历禁用新的自动播放，已有的音乐保持时间和增益。只取消尚未成功的起播。
export function audioOnEntry(pathname: string, compactViewport: boolean, autoConsumed: boolean, playing: boolean) {
  const policy = audioPolicy(pathname, compactViewport, autoConsumed)
  return { ...policy, cancelStart: policy.quiet && !playing, waiting: policy.automatic && !playing }
}
