export const compactQuery = '(max-width: 640px)'

export function isResumePath(pathname: string) {
  return /^\/resume(?:\/(?:index\.html)?)?$/.test(pathname.split(/[?#]/, 1)[0])
}

export function isStudioPath(pathname: string) {
  return /^\/studio(?:\/(?:index\.html)?)?$/.test(pathname.split(/[?#]/, 1)[0])
}

// 路由静默和用户主动关停分开处理，简历不改写本次会话的音乐偏好。
export function audioPolicy(pathname: string, narrow: boolean, autoConsumed: boolean) {
  const quiet = isResumePath(pathname)
  return { quiet, compact: quiet || narrow || isStudioPath(pathname), automatic: !quiet && !autoConsumed }
}
