export const expandedQuery =
  '(min-width: 1200px) and (min-height: 720px) and (hover: hover) and (pointer: fine)'

type Box = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>

export type AudioPlacement = { folded: boolean; lift: number }

// 始终从未位移的右下角算。收合只改变抽屉宽度，保留 24px 退出缓冲，
// 避免滚动方向反转时在临界位置反复开合。
export function audioDock(
  controls: Box[],
  panel: Pick<DOMRect, 'width' | 'height'>,
  area: Box,
  previous: AudioPlacement = { folded: false, lift: 0 },
  manual = false,
): AudioPlacement {
  const gap = 8
  const hysteresis = 24
  const right = controls.filter(
    (box) =>
      box.right > box.left &&
      box.bottom > box.top &&
      box.left < area.right + gap &&
      box.bottom > area.top &&
      box.right > area.right - panel.width - gap,
  )
  const blocks = (box: Box, width: number, bottom: number, pad = gap) =>
    box.right > area.right - width - gap && box.top < bottom + pad && box.bottom > bottom - panel.height - pad
  const folded =
    !manual &&
    panel.width > panel.height &&
    right.some((box) => blocks(box, panel.width, area.bottom, gap + (previous.folded ? hysteresis : 0)))
  const width = folded ? panel.height : panel.width
  const maxLift = Math.max(0, area.bottom - panel.height - area.top)
  const held = Math.min(previous.lift, maxLift)
  if (
    held &&
    right.some((box) => blocks(box, width, area.bottom, gap + hysteresis)) &&
    !right.some((box) => blocks(box, width, area.bottom - held))
  )
    return { folded, lift: held }

  // 以按钮实际边缘为界，只上移到最近的安全空隙，叠放的操作栏一起避开。
  let bottom = area.bottom
  for (const box of right.sort((a, b) => b.bottom - a.bottom)) {
    if (blocks(box, width, bottom)) bottom = box.top - gap
  }
  return { folded, lift: Math.min(maxLift, Math.ceil(area.bottom - bottom)) }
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
export function audioOnEntry(
  pathname: string,
  compactViewport: boolean,
  autoConsumed: boolean,
  playing: boolean,
) {
  const policy = audioPolicy(pathname, compactViewport, autoConsumed)
  return { ...policy, cancelStart: policy.quiet && !playing, waiting: policy.automatic && !playing }
}
