export const expandedQuery = '(min-width: 1200px) and (min-height: 720px) and (hover: hover) and (pointer: fine)'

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
