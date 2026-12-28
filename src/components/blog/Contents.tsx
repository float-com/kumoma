import { useEffect, useRef, useState } from 'react'
import { ChevronDown, List } from 'lucide-react'
import type { Heading } from '../../lib/markdown'
import { fragmentText } from '../../lib/headingAnchors'

// 只在进页或跨越断点时改变默认状态，普通 resize 不打断读者手动展开的目录。
export function useReadingDetails(enabled = true) {
  const ref = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    if (!enabled) return
    const compact = matchMedia('(max-width: 940px), (max-width: 1024px) and (orientation: portrait)')
    const sync = () => {
      if (ref.current) ref.current.open = !compact.matches
    }
    sync()
    compact.addEventListener('change', sync)
    return () => compact.removeEventListener('change', sync)
  }, [enabled])
  return ref
}

export default function Contents({ items, online = false }: { items: Heading[]; online?: boolean }) {
  const [active, setActive] = useState('')
  const ref = useReadingDetails(items.length > 0)
  useEffect(() => {
    const update = () => {
      let selected = items[0]?.id
      for (const { id } of items) {
        const node = document.getElementById(id)
        if (node && node.getBoundingClientRect().top < 185) selected = id
      }
      setActive(selected || '')
    }
    // 静态正文由浏览器定位。在线正文异步生成后再定位，并兼容旧的数字目录。
    if (online && location.hash) {
      const name = fragmentText(location.hash)
      const anchor = document.getElementById(name)
      if (anchor?.matches('.online-markdown :is(h1,h2,h3,h4,h5,h6)')) anchor.scrollIntoView()
      else if (/^section-\d+$/.test(name)) {
        const legacy = items[Number(name.slice(8)) - 1]
        if (legacy) document.getElementById(legacy.id)?.scrollIntoView()
      }
    }
    if (!items.length) return
    update()
    window.addEventListener('scroll', update, { passive: true })
    window.addEventListener('resize', update)
    return () => {
      window.removeEventListener('scroll', update)
      window.removeEventListener('resize', update)
    }
  }, [items, online])
  if (!items.length) return null
  return (
    <div className="toc-rail">
      <details className="panel toc" ref={ref}>
        <summary>
          <List size={17} />
          文章目录
          <ChevronDown size={15} />
        </summary>
        {items.map((item) => (
          <a
            key={item.id}
            className={(item.sub ? 'sub ' : '') + (active === item.id ? 'active' : '')}
            aria-current={active === item.id ? 'location' : undefined}
            href={'#' + item.id}
          >
            {item.text}
          </a>
        ))}
      </details>
    </div>
  )
}
