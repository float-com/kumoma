import { useEffect, useRef, useState } from 'react'
import { ChevronsRight, MessageCircleMore } from 'lucide-react'
import { site } from '../../config/site'
import { greeting, secretLine } from '../../lib/greetings'
import { unlock } from '../../lib/feedback'

const motionOn = () => document.documentElement.dataset.particles !== 'off'
const kumoTouches = [
  '诶，被你点到啦！这片银杏书签借你夹在代码里吧。',
  '风刚好吹过发梢——今天的代码写得顺手吗？',
  '茶杯还热着呢，写累了就来云隙歇一会儿吧。',
]

export default function AvgDialogueBox() {
  const [index, setIndex] = useState(0)
  const [typing, setTyping] = useState(true)
  const lastLetter = useRef<HTMLSpanElement>(null)
  const [first, setFirst] = useState(site.dialogue[0])
  const [customLine, setCustomLine] = useState<string | null>(null)
  const [secret, setSecret] = useState(false)
  const taps = useRef({ time: 0, count: 0 })
  const touchIdx = useRef(0)

  useEffect(() => {
    setFirst(greeting(new Date().getHours()))
  }, [])

  // 响应看板娘轻触与日夜主题切换，让 Kumo 像真正陪伴在旁的伙伴一样给出回应。
  useEffect(() => {
    const onTap = () => {
      const now = performance.now()
      const count = now - taps.current.time < 900 ? taps.current.count + 1 : 1
      taps.current = { time: now, count }
      if (count >= 5) {
        taps.current.count = 0
        setCustomLine(null)
        setSecret(true)
        setTyping(motionOn())
        unlock('knock')
        return
      }
      setSecret(false)
      setCustomLine(kumoTouches[touchIdx.current++ % kumoTouches.length])
      setTyping(motionOn())
    }
    document.addEventListener('kumoma:kumo-tap', onTap)

    let lastTheme = document.documentElement.dataset.theme
    const observer = new MutationObserver(() => {
      const nextTheme = document.documentElement.dataset.theme
      if (!nextTheme || nextTheme === lastTheme) return
      lastTheme = nextTheme
      setSecret(false)
      setCustomLine(
        nextTheme === 'dark'
          ? '夜色落下来啦，我把窗边的焙茶灯调暖一点。'
          : '天亮啦！推开窗，看看云隙漏下的第一缕光。',
      )
      setTyping(motionOn())
    })
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => {
      document.removeEventListener('kumoma:kumo-tap', onTap)
      observer.disconnect()
    }
  }, [])

  const line = secret ? secretLine : (customLine ?? (index === 0 ? first : site.dialogue[index]))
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
  }, [line, typing])

  function advance() {
    if (typing) {
      setTyping(false)
      return
    }
    if (secret || customLine) {
      setSecret(false)
      setCustomLine(null)
      setTyping(motionOn())
      return
    }
    const next = (index + 1) % site.dialogue.length
    setIndex(next)
    setTyping(motionOn())
    if (next === site.dialogue.length - 1) unlock('wind')
  }

  function knock() {
    const now = performance.now()
    const count = now - taps.current.time < 720 ? taps.current.count + 1 : 1
    taps.current = { time: now, count }
    if (count === 5) {
      taps.current.count = 0
      setCustomLine(null)
      setSecret(true)
      setTyping(motionOn())
      unlock('knock')
    } else {
      advance()
    }
  }

  return (
    <div className="dialogue" data-typing={typing}>
      <button
        type="button"
        onClick={knock}
        className="portrait"
        aria-label={typing ? '显示完整台词' : '切换角色台词'}
      >
        <img key={line} src={site.avatar} alt="" width="60" height="60" />
      </button>
      <div className="words">
        <strong>
          <MessageCircleMore size={15} />
          {site.speaker}
          <span>// {secret ? 'EX' : customLine ? 'LIVE' : String(index + 1).padStart(2, '0')}</span>
        </strong>
        <p aria-live="polite" aria-atomic="true">
          <span className="sr-only">{line}</span>
          <span className="type-line" key={line} aria-hidden="true">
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
        onClick={() => {
          taps.current.count = 0
          advance()
        }}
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
