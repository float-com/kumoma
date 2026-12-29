import { useEffect, useRef, useState } from 'react'
import { ChevronDown, Search, X } from 'lucide-react'
import { tagCapacity, type TagCount } from '../../lib/blogFilters'

type Props = {
  counts: TagCount[]
  selected: string[]
  toggle: (tag: string) => void
}

function TagName({ tag, count }: TagCount) {
  return (
    <>
      <span>#{tag}</span>
      <small>{count}</small>
    </>
  )
}

export default function TagPicker({ counts, selected, toggle }: Props) {
  const [capacity, setCapacity] = useState(8)
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const root = useRef<HTMLDivElement>(null)
  const measure = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const limit = Math.max(capacity, selected.length)
  const rest = counts.slice(limit)
  useEffect(() => {
    const box = root.current
    const probe = measure.current
    if (!box || !probe) return
    function fit() {
      if (!box || !probe) return
      const widths = Array.from(probe.children, (el) => el.getBoundingClientRect().width)
      const more = widths.pop() ?? 0
      setCapacity(tagCapacity(box.clientWidth, widths, more, counts.length, selected.length))
    }
    fit()
    const watcher = new ResizeObserver(fit)
    watcher.observe(box)
    watcher.observe(probe)
    return () => watcher.disconnect()
  }, [counts, selected.length])

  function close(focus = false) {
    setOpen(false)
    setSearch('')
    if (focus) trigger.current?.focus({ preventScroll: true })
  }
  useEffect(() => {
    if (!open) return
    const outside = (e: Event) => {
      if (!root.current?.contains(e.target as Node)) close()
    }
    const keydown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        close(true)
      }
    }
    input.current?.focus({ preventScroll: true })
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    document.addEventListener('keydown', keydown)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
      document.removeEventListener('keydown', keydown)
    }
  }, [open])

  function tagButton(item: TagCount) {
    return (
      <button
        key={item.tag}
        type="button"
        className="tag-pill"
        title={item.tag}
        aria-label={item.tag + '，' + item.count + ' 篇'}
        aria-pressed={selected.includes(item.tag)}
        onClick={() => toggle(item.tag)}
      >
        <TagName {...item} />
      </button>
    )
  }
  const found = search.trim()
    ? counts.filter(({ tag }) => tag.toLowerCase().includes(search.trim().toLowerCase()))
    : rest
  if (!counts.length) return null
  return (
    <div ref={root} className="tag-picker" role="group" aria-label="文章标签">
      <div className="tag-row">{counts.slice(0, limit).map(tagButton)}</div>
      <div className="tag-probe" aria-hidden="true">
        <div className="tag-ruler" ref={measure}>
          {counts.slice(0, 8).map((item) => (
            <span key={item.tag} className="tag-pill">
              <TagName {...item} />
            </span>
          ))}
          <span className="more tag-more">
            更多标签 ({counts.length}) <ChevronDown size={15} />
          </span>
        </div>
      </div>
      {(rest.length > 0 || open) && (
        <button
          ref={trigger}
          type="button"
          className="more tag-more"
          aria-expanded={open}
          aria-controls="article-tags"
          onClick={() => (open ? close() : setOpen(true))}
        >
          更多标签 ({rest.length}) <ChevronDown size={15} />
        </button>
      )}
      {open && (
        <div className="tag-popover" id="article-tags">
          <div className="tag-bar">
            <label className="search-box">
              <Search size={16} />
              <input
                ref={input}
                type="search"
                aria-label="搜索标签"
                placeholder="搜索全部标签…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            <button type="button" aria-label="收起更多标签" onClick={() => close(true)}>
              <X size={17} />
            </button>
          </div>
          <div className="tag-grid">
            {!search.trim() && counts.slice(0, selected.length).map(tagButton)}
            {found.map(tagButton)}
            {search.trim() && !found.length && <p>没有匹配的标签</p>}
          </div>
        </div>
      )}
    </div>
  )
}
