// 画布按需解码的资源也要参与构建产物的路径和大小写巡检。
export const footerSheets = {
  walk: '/images/avatar/kumo-chibi-walk.webp',
  hug: '/images/avatar/kumo-hug-squirrel.webp',
  squirrel: '/images/avatar/xiaohutao-chibi.webp',
} as const

export function spriteSheet(path: string, repaint: () => void, signal: AbortSignal) {
  const sheet = new Image()
  sheet.fetchPriority = 'low'
  sheet.decoding = 'sync'
  sheet.addEventListener('load', repaint, { once: true, signal })
  sheet.src = path
  return sheet
}

export function ready(sheet: HTMLImageElement) {
  return sheet.complete && sheet.naturalWidth > 0
}

export function pose(frame: number) {
  return { frame, lift: 0, tilt: 0, sx: 1, sy: 1 }
}

export type Pose = ReturnType<typeof pose>

// 松鼠在前景横穿时，保留云隙上半身的回顶热区。提前一小段距离分开，
// 避免在指针落下的相邻两帧间突然换目标。角色本身仍按原轨迹绘制。
export function squirrelHitArea(dx: number, walkerMiddle: number, top: number, size: number) {
  const crossing = Math.abs(dx) < size / 2 + 10 && top < walkerMiddle + 4
  return { top: crossing ? walkerMiddle + 4 : top, crossing }
}

// 先画地面投影，再以脚底为轴翻转、蹬地、腾空。两者使用同一帧的地面高度。
export function drawActor(
  ctx: CanvasRenderingContext2D,
  sheet: HTMLImageElement,
  count: 1 | 4 | 8,
  state: Pose,
  x: number,
  bottom: number,
  width: number,
  direction: number,
  ground: CanvasGradient,
) {
  if (!ready(sheet)) return
  const squirrel = count === 4
  const frame = ((state.frame % count) + count) % count
  const sw = sheet.naturalWidth / count
  const sh = sheet.naturalHeight
  const height = (width * sh) / sw
  const cx = x + width / 2
  const foot = bottom - height * (squirrel ? 0.08 : 0.05)
  const bob = frame === 3 || frame === 7 ? 5 : frame === 1 || frame === 5 ? -1.5 : 0
  const scale = squirrel
    ? Math.max(0.48, 1 - Math.max(0, state.lift) / 38)
    : Math.max(0.62, Math.min(1.06, 1 - (state.lift + bob) / 52))
  ctx.save()
  ctx.translate(cx, foot)
  ctx.scale((squirrel ? 13 : 17) * scale, (squirrel ? 3 : 3.5) * scale)
  ctx.globalAlpha = state.lift < -6 ? 0.2 : Math.min(scale, squirrel ? 0.82 : 0.95)
  ctx.fillStyle = ground
  ctx.fillRect(-1, -1, 2, 2)
  ctx.restore()

  ctx.save()
  ctx.translate(cx, foot - state.lift)
  ctx.scale(direction, 1)
  ctx.rotate((state.tilt * Math.PI) / 180)
  ctx.scale(state.sx, state.sy)
  ctx.drawImage(sheet, frame * sw, 0, sw, sh, -width / 2, bottom - foot - height, width, height)
  ctx.restore()
}
