export function fragmentText(hash: string) {
  try {
    return decodeURIComponent(hash.slice(1))
  } catch {
    return hash.slice(1)
  }
}

// 重名标题与原本就带有后缀的标题共享同一组已占用 ID。
export function headingAnchors(occupied: (id: string) => boolean) {
  const used = new Set<string>()
  const next = new Map<string, number>()
  const aliases = new Map<string, string>()
  function add(text: string) {
    const base =
      text
        .trim()
        .replace(/\s+/g, '-')
        .replace(/[^\p{L}\p{N}\p{M}_-]/gu, '') || 'section'
    let n = next.get(base) ?? 1
    let id = base
    while (used.has(id) || occupied(id)) id = base + '-' + ++n
    next.set(base, n)
    used.add(id)
    if (!aliases.has(text)) aliases.set(text, id)
    if (!aliases.has(base)) aliases.set(base, id)
    return id
  }
  function resolve(hash: string) {
    const name = fragmentText(hash)
    return used.has(name) ? name : aliases.get(name)
  }
  return { add, resolve }
}
