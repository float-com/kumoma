import { useEffect, useState } from 'react'
import { ChevronsRight, MessageCircleMore } from 'lucide-react'
import { site } from '../../config/site'

export default function AvgDialogueBox() {
  const [index, setIndex] = useState(0)
  const [count, setCount] = useState(Infinity)
  const line = site.dialogue[index]
  function next() {
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) setCount(0)
    setIndex((i) => (i + 1) % site.dialogue.length)
  }
  useEffect(() => {
    if (count >= line.length) return
    const timer = setTimeout(() => setCount((c) => c + 1), 45)
    return () => clearTimeout(timer)
  }, [line, count])
  return (
    <div className="dialogue">
      <button onClick={next} className="portrait" aria-label="切换角色台词">
        <img src={site.avatar} alt="" width="60" height="60" />
      </button>
      <div className="words">
        <strong>
          <MessageCircleMore size={15} />
          {site.speaker}
          <span>// {String(index + 1).padStart(2, '0')}</span>
        </strong>
        <p aria-live="polite" aria-label={line}>
          {line.slice(0, count)}
        </p>
      </div>
      <button onClick={next} className="next" aria-label="下一句">
        <span>下一句</span>
        <ChevronsRight size={20} />
      </button>
    </div>
  )
}
