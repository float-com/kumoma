import { useEffect, useRef, useState } from 'react'
import { ChevronsRight, MessageCircleMore } from 'lucide-react'
import { site } from '../../config/site'
import { unlock } from '../../lib/feedback'

const reduceMotion = '(prefers-reduced-motion: reduce)'

export default function AvgDialogueBox() {
  const [index, setIndex] = useState(0)
  const [typing, setTyping] = useState(true)
  const lastLetter = useRef<HTMLSpanElement>(null)
  const line = site.dialogue[index]
  const letters = Array.from(line)

  useEffect(() => {
    if (!typing) return
    // 首屏动画可能在 React 接管前就已结束。只跟踪末字，无需逐字设置定时器。
    const animation = lastLetter.current?.getAnimations()[0]
    if (!animation) {
      setTyping(false)
      return
    }
    let current = true
    const finish = () => {
      if (current) setTyping(false)
    }
    animation.finished.then(finish, finish)
    return () => {
      current = false
    }
  }, [index, typing])

  function advance() {
    if (typing) {
      setTyping(false)
      return
    }
    const next = (index + 1) % site.dialogue.length
    setIndex(next)
    setTyping(!matchMedia(reduceMotion).matches)
    if (next === site.dialogue.length - 1) unlock('wind')
  }

  return (
    <div className="dialogue" data-typing={typing}>
      <button
        type="button"
        onClick={advance}
        className="portrait"
        aria-label={typing ? '显示完整台词' : '切换角色台词'}
      >
        <img key={index} src={site.avatar} alt="" width="60" height="60" />
      </button>
      <div className="words">
        <strong>
          <MessageCircleMore size={15} />
          {site.speaker}
          <span>// {String(index + 1).padStart(2, '0')}</span>
        </strong>
        <p aria-live="polite" aria-atomic="true">
          <span className="sr-only">{line}</span>
          <span className="type-line" key={index} aria-hidden="true">
            {letters.map((letter, i) => (
              <span
                key={i}
                ref={i === letters.length - 1 ? lastLetter : null}
                style={{ animationDelay: i * 38 + 'ms' }}
              >
                {letter}
              </span>
            ))}
          </span>
        </p>
      </div>
      <button
        type="button"
        onClick={advance}
        className="dialogue-step"
        aria-label={typing ? '跳过打字' : '下一句'}
      >
        <span className="next">
          <span>{typing ? '跳过' : '下一句'}</span>
          <ChevronsRight size={20} />
        </span>
      </button>
    </div>
  )
}
