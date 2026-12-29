// 只比较解析后的完整源。自家域名作为外链的用户名或子串时不得命中。
export function imageReferrerPolicy(
  src: string,
  cdn = import.meta.env?.PUBLIC_MEDIA_CDN_ORIGIN || import.meta.env?.PUBLIC_HERO_MEDIA_BASE,
  origin = typeof location !== 'undefined' ? location.origin : 'https://local.invalid',
): ReferrerPolicy {
  try {
    const url = new URL(src, origin)
    if (
      /^https?:$/.test(url.protocol) &&
      !url.username &&
      !url.password &&
      (url.origin === origin || (cdn && url.origin === new URL(cdn).origin))
    )
      return 'strict-origin-when-cross-origin'
  } catch {
    // 无效 URL 不发送来源。
  }
  return 'no-referrer'
}

export function imageAlignment(src: string) {
  const position = /#pic_(center|left|right)$/.exec(src)?.[1]
  return position ? 'md-img-' + position : ''
}
