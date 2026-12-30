import { useEffect, useRef, useState } from 'react'
import { BookmarkCheck, BookmarkPlus, ChevronDown, List } from 'lucide-react'
import type { Heading } from '../../lib/markdown'
import { fragmentText } from '../../lib/headingAnchors'
import { readUrl } from '../../lib/articles'
import { readBookmark, removeBookmark, saveBookmark, watchBookmark, type Bookmark } from '../../lib/bookmark'
import { notify } from '../../lib/feedback'

const compactReading = '(max-width: 940px), (max-width: 1024px) and (orientation: portrait)'

// 只在进页或跨越断点时改变默认状态，普通 resize 不打断读者手动展开的目录。
export function useReadingDetails(enabled = true) {
  const ref = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    if (!enabled) return
    const compact = matchMedia(compactReading)
    const sync = () => {
      if (ref.current) ref.current.open = !compact.matches
    }
    sync()
    compact.addEventListener('change', sync)
    return () => compact.removeEventListener('change', sync)
  }, [enabled])
  return ref
}

function visibleHeading(node: HTMLElement) {
  // 折叠容器中的内容有时仍有布局坐标。保留各层直接 summary 中可见的标题。
  let child = node
  for (let parent = node.parentElement; parent; parent = parent.parentElement) {
    if (parent instanceof HTMLDetailsElement && !parent.open && child.tagName !== 'SUMMARY') return false
    child = parent
  }
  return node.getClientRects?.().length !== 0 && node.checkVisibility?.() !== false
}

function headingOffsets(node?: HTMLElement | null) {
  const css = typeof getComputedStyle === 'function'
  const padding = css ? parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) : NaN
  const margin = node && css ? parseFloat(getComputedStyle(node).scrollMarginTop) || 0 : 0
  return { line: (Number.isFinite(padding) ? padding : 110) + margin, margin }
}

function canAnimate() {
  return (
    document.documentElement?.dataset?.particles !== 'off' &&
    typeof matchMedia === 'function' &&
    !matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

type Destination = { id: string; moving: boolean; top?: number }

function currentChapter(items: Heading[], destination: Destination) {
  if (!items.length) return
  if (destination.moving) return items.find(({ id }) => id === destination.id)
  // 浏览器定位锚点同时考虑站点顶栏和窄屏阅读工具条的留白。
  const first = document.getElementById(items[0].id)
  const { line, margin } = headingOffsets(first)
  const tolerance = 16
  if (destination.id) {
    const node = document.getElementById(destination.id)
    if (node && visibleHeading(node)) {
      // 聚焦吸顶的夹签按钮时浏览器会回滚少许。仅给显式目标留出工具条这一行，
      // 普通滚动仍按 16px 判断，避免相邻的下一个标题提前接管。
      const offset = node.getBoundingClientRect().top - line
      const atTarget = destination.top !== undefined && Math.abs(window.scrollY - destination.top) <= 2
      if (atTarget || (offset >= -tolerance && offset <= Math.max(tolerance, margin)))
        return items.find(({ id }) => id === destination.id)
    }
  }
  if (window.scrollY === 0) return
  return items.findLast(({ id }) => {
    const node = document.getElementById(id)
    return node && node.getBoundingClientRect().top <= line + tolerance && visibleHeading(node)
  })
}

interface Props {
  items: Heading[]
  online?: boolean
  article?: Pick<Bookmark, 'slug' | 'title'>
}

export default function Contents({ items, online = false, article }: Props) {
  const [active, setActive] = useState('')
  const [bookmark, setBookmark] = useState<Bookmark | null>(null)
  const slug = article?.slug
  const saved = !!slug && bookmark?.slug === slug
  const ref = useReadingDetails(items.length > 0)
  const destination = useRef<Destination>({ id: '', moving: false })
  const follow = useRef<((id: string, clicked?: boolean) => void) | null>(null)
  useEffect(() => {
    if (slug) return watchBookmark(setBookmark)
  }, [slug])
  useEffect(() => {
    let timer: number | undefined
    let flashTimer: number | undefined
    let flash: HTMLElement | undefined
    let pending: HTMLElement | undefined
    const clearFlash = () => {
      clearTimeout(flashTimer)
      flash?.removeAttribute('data-heading-flash')
      flash = undefined
    }
    const update = () => setActive(currentChapter(items, destination.current)?.id ?? '')
    const settle = () => {
      clearTimeout(timer)
      const target = destination.current
      target.moving = false
      if (pending && target.top !== undefined && Math.abs(window.scrollY - target.top) <= 2 && canAnimate()) {
        flash = pending
        flash.setAttribute('data-heading-flash', '')
        flashTimer = window.setTimeout(clearFlash, 600)
      }
      pending = undefined
      update()
    }
    const scrollEnd = () => {
      // 快速改点另一节时，前一次动画中止也会触发 scrollend。
      const { moving, top } = destination.current
      if (moving && (top === undefined || Math.abs(window.scrollY - top) <= 2)) settle()
    }
    const onScroll = () => {
      if (destination.current.moving) {
        // 主线程繁忙时相邻帧可能相隔数百毫秒。优先等原生 scrollend；
        // 兜底定时器执行时再比对滚动位置，避免把尚未派发的滚动误判为结束。
        clearTimeout(timer)
        const lastY = window.scrollY
        timer = window.setTimeout?.(
          () => {
            const { top, moving } = destination.current
            if (!moving) return
            if (top !== undefined && Math.abs(top - window.scrollY) > 2 && lastY !== window.scrollY) {
              onScroll()
            } else {
              settle()
            }
          },
          'onscrollend' in window ? 750 : 180,
        )
      }
      update()
    }
    const locate = (name: string, clicked = false) => {
      clearTimeout(timer)
      clearFlash()
      pending = undefined
      destination.current = { id: '', moving: false }
      let id = name
      let anchor = document.getElementById(id)
      if (online && !anchor && /^section-\d+$/.test(name)) {
        id = items[Number(name.slice(8)) - 1]?.id ?? ''
        anchor = document.getElementById(id)
      }
      const listed = items.some((item) => item.id === id)
      if (anchor && (listed || anchor.matches('.article .prose :is(h1,h2,h3,h4,h5,h6)'))) {
        for (let parent = anchor.parentElement; parent; parent = parent.parentElement) {
          if (parent instanceof HTMLDetailsElement) parent.open = true
        }
        if (listed) destination.current = { id, moving: true }
        if (clicked && typeof history !== 'undefined') {
          history.replaceState(history.state, '', '#' + encodeURIComponent(id))
        }
        if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
          // 折叠目录和展开正文之后再读坐标。末节不足一屏时，目标是文档底部。
          const offset = anchor.getBoundingClientRect().top + window.scrollY - headingOffsets(anchor).line
          const bottom = document.documentElement.scrollHeight - window.innerHeight
          const top = Math.max(0, Math.min(offset, Number.isFinite(bottom) ? bottom : offset))
          const smooth = clicked && canAnimate()
          if (listed) destination.current.top = top
          if (smooth) pending = anchor
          window.scrollTo({ top, behavior: smooth ? 'smooth' : 'instant' })
          if (!smooth || Math.abs(window.scrollY - top) <= 2) return settle()
        } else {
          anchor.scrollIntoView({ block: 'start', behavior: 'instant' })
        }
      } else if (slug && !anchor) {
        const mark = readBookmark()
        if (mark?.slug === slug && mark.headingId === name) window.scrollTo(0, 0)
      }
      onScroll()
    }
    const hashChange = () => locate(fragmentText(location.hash))
    follow.current = locate
    if (location.hash) hashChange()
    else update()
    if (typeof window === 'undefined') return
    window.addEventListener('hashchange', hashChange)
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('scrollend', scrollEnd)
    window.addEventListener('resize', update)
    document.addEventListener?.('toggle', update, true)
    return () => {
      follow.current = null
      clearTimeout(timer)
      clearFlash()
      window.removeEventListener('hashchange', hashChange)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('scrollend', scrollEnd)
      window.removeEventListener('resize', update)
      document.removeEventListener?.('toggle', update, true)
    }
  }, [items, online, slug])
  function toggleBookmark() {
    if (!article) return
    if (readBookmark()?.slug === article.slug) {
      const persisted = removeBookmark()
      notify(persisted ? '已取下银杏书签' : '本页已取下书签', 'note')
      return
    }
    const chapter = currentChapter(items, destination.current)
    const href = online ? readUrl(article.slug) : '/blog/' + article.slug + '/'
    const persisted = saveBookmark({
      slug: article.slug,
      title: article.title,
      href: chapter ? href + '#' + encodeURIComponent(chapter.id) : href,
      headingId: chapter?.id,
      headingText: chapter?.text,
      savedAt: Date.now(),
    })
    notify(
      persisted ? '已夹书签' : '已临时夹入书签',
      'note',
      persisted ? chapter?.text : '仅本次浏览有效',
    )
  }
  const button = article && (
    <button
      type="button"
      className="bookmark-toggle"
      data-bookmark=""
      data-music-control=""
      aria-pressed={saved}
      title={saved ? '已记住当前阅读进度，点击可取消书签' : '记住当前阅读章节，下次可在首页和银杏手账一键续读'}
      onClick={toggleBookmark}
    >
      {saved ? <BookmarkCheck size={16} aria-hidden /> : <BookmarkPlus size={16} aria-hidden />}
      {saved ? '已夹书签' : '夹入书签'}
    </button>
  )
  if (!items.length) return button ?? null
  return (
    <div className="toc-rail">
      <div className="reading-stack">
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
              onClick={(event) => {
                if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || !follow.current)
                  return
                event.preventDefault?.()
                if (ref.current && matchMedia(compactReading).matches) ref.current.open = false
                follow.current(item.id, true)
              }}
            >
              {item.text}
            </a>
          ))}
        </details>
        {button}
      </div>
    </div>
  )
}
