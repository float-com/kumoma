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

function currentChapter(items: Heading[]) {
  if (window.scrollY === 0) return
  return items.findLast(({ id }) => {
    const node = document.getElementById(id)
    return node && node.getBoundingClientRect().top < 185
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
  useEffect(() => {
    if (slug) return watchBookmark(setBookmark)
  }, [slug])
  useEffect(() => {
    const update = () => setActive(currentChapter(items)?.id ?? '')
    // 静态正文由浏览器定位。在线正文异步生成后再定位，并兼容旧的数字目录。
    if ((online || slug) && location.hash) {
      const name = fragmentText(location.hash)
      const anchor = document.getElementById(name)
      if (online && anchor?.matches('.online-markdown :is(h1,h2,h3,h4,h5,h6)')) anchor.scrollIntoView()
      else if (online && /^section-\d+$/.test(name)) {
        const legacy = items[Number(name.slice(8)) - 1]
        if (legacy) document.getElementById(legacy.id)?.scrollIntoView()
      } else if (slug && !anchor) {
        const mark = readBookmark()
        if (mark?.slug === slug && mark.headingId === name) window.scrollTo(0, 0)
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
  }, [items, online, slug])
  function toggleBookmark() {
    if (!article) return
    if (readBookmark()?.slug === article.slug) {
      const persisted = removeBookmark()
      notify(persisted ? '已取下银杏书签' : '本页已取下书签', 'note')
      return
    }
    const chapter = currentChapter(items)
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
      persisted ? '银杏已夹在这里' : '已临时夹住此页',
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
      title={saved ? '取下这篇文章的书签' : '把当前阅读位置保存在本机'}
      onClick={toggleBookmark}
    >
      {saved ? <BookmarkCheck size={16} aria-hidden /> : <BookmarkPlus size={16} aria-hidden />}
      {saved ? '已夹银杏' : '夹住此页'}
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
              onClick={() => {
                if (ref.current && matchMedia(compactReading).matches) ref.current.open = false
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
