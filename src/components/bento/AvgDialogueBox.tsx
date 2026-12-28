import { useEffect, useRef, useState } from 'react'
import { ChevronsRight, MessageCircleMore } from 'lucide-react'
import { site } from '../../config/site'
import { dialogueDeck, dialogueUnits, greeting, secretLine } from '../../lib/greetings'
import { unlock } from '../../lib/feedback'

const motionOn = () => document.documentElement.dataset.particles !== 'off'
const kumoTouches = [
  '诶，被你点到啦！这片银杏书签借你夹在代码里吧。',
  '风刚好吹过发梢——今天的代码写得顺手吗？',
  '茶杯还热着呢，写累了就来云隙歇一会儿吧。',
  '愿你平安喜乐，万事胜意呀。',
]

const progressKey = 'kumoma-wind-lines'
const ordinary = new Set<string>(site.dialogue)
type Cue =
  | { kind: 'greeting' }
  | { kind: 'ordinary'; index: number }
  | { kind: 'live'; text: string }
  | { kind: 'secret' }

export default function AvgDialogueBox() {
  const [cue, setCue] = useState<Cue>({ kind: 'greeting' })
  const [hello, setHello] = useState('欢迎来到云隙，风把银杏叶送到了窗前。')
  const heard = useRef(new Set<string>())
  const last = useRef<number | null>(null)
  const [typing, setTyping] = useState(true)
  const lastLetter = useRef<HTMLSpanElement>(null)
  const secret = cue.kind === 'secret'
  const [hovered, setHovered] = useState(false)
  const taps = useRef({ time: 0, count: 0 })
  const touchIdx = useRef(0)
  const deck = useRef<number[]>([])

  useEffect(() => {
    setHello(greeting(new Date().getHours()))
  }, [])

  function advanceRandom() {
    if (!deck.current.length) deck.current = dialogueDeck(site.dialogue.length, last.current)
    const index = deck.current.pop()
    if (index === undefined) return
    last.current = index
    setCue({ kind: 'ordinary', index })
    setTyping(motionOn())
  }

  // 响应看板娘轻触与日夜主题切换，让 Kumo 像真正陪伴在旁的伙伴一样给出回应。
  useEffect(() => {
    const onTap = () => {
      const now = performance.now()
      const count = now - taps.current.time < 900 ? taps.current.count + 1 : 1
      taps.current = { time: now, count }
      if (count >= 5) {
        taps.current.count = 0
        setCue({ kind: 'secret' })
        setTyping(motionOn())
        unlock('knock')
        return
      }
      setCue({ kind: 'live', text: kumoTouches[touchIdx.current++ % kumoTouches.length] })
      setTyping(motionOn())
    }
    document.addEventListener('kumoma:kumo-tap', onTap)

    let lastTheme = document.documentElement.dataset.theme
    const observer = new MutationObserver(() => {
      const nextTheme = document.documentElement.dataset.theme
      if (!nextTheme || nextTheme === lastTheme) return
      lastTheme = nextTheme
      setCue({
        kind: 'live',
        text:
          nextTheme === 'dark'
            ? '夜色落下来啦，我把窗边的焙茶灯调暖一点。'
            : '天亮啦！推开窗，看看云隙漏下的第一缕光。',
      })
      setTyping(motionOn())
    })
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => {
      document.removeEventListener('kumoma:kumo-tap', onTap)
      observer.disconnect()
    }
  }, [])

  const line =
    cue.kind === 'ordinary'
      ? site.dialogue[cue.index]
      : cue.kind === 'live'
        ? cue.text
        : secret
          ? secretLine
          : hello
  const letters = typing ? dialogueUnits(line) : null

  useEffect(() => {
    if (cue.kind !== 'ordinary' || typing || heard.current.size >= 3) return
    // 只计已显示完整的普通台词。切页后续记，同一句再出现也只占一个名额。
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(progressKey) || '[]')
      if (Array.isArray(saved)) {
        for (const item of saved) if (ordinary.has(item)) heard.current.add(item)
      }
    } catch {
      // 本机存储不可用时仍可在本页累计。
    }
    heard.current.add(line)
    try {
      localStorage.setItem(progressKey, JSON.stringify([...heard.current].slice(0, 3)))
    } catch {}
    if (heard.current.size >= 3) unlock('wind')
  }, [cue, line, typing])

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

  // 每 15 秒静谧自动随机轮换一句诗意台词（悬停、打字、后台或关闭动效时自动暂停）。
  useEffect(() => {
    if (typing || hovered || secret) return
    const timer = window.setInterval(() => {
      if (document.hidden || !motionOn()) return
      advanceRandom()
    }, 15000)
    return () => clearInterval(timer)
  }, [typing, hovered, secret])

  function advance() {
    if (typing) {
      setTyping(false)
      return
    }
    advanceRandom()
  }

  function knock() {
    const now = performance.now()
    const count = now - taps.current.time < 720 ? taps.current.count + 1 : 1
    taps.current = { time: now, count }
    if (count === 5) {
      taps.current.count = 0
      setCue({ kind: 'secret' })
      setTyping(motionOn())
      unlock('knock')
    } else {
      advance()
    }
  }

  const badgeCode = secret
    ? 'EX'
    : cue.kind === 'live'
      ? 'LIVE'
      : cue.kind === 'greeting'
        ? '00'
        : String(cue.index + 1).padStart(2, '0')

  return (
    <div
      className="dialogue"
      data-typing={typing}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <button
        type="button"
        onClick={knock}
        className="portrait"
        aria-label={typing ? '显示完整台词' : '随机切换角色台词'}
      >
        <img key={line} src={site.avatar} alt="" width="60" height="60" />
      </button>
      <div className="words">
        <strong>
          <MessageCircleMore size={15} />
          {site.speaker}
          <span>// {badgeCode}</span>
        </strong>
        <p aria-live="polite" aria-atomic="true">
          <span className="sr-only">{line}</span>
          <span className="type-line" key={line} aria-hidden="true">
            {letters
              ? letters.map((letter, i) => (
                  <span
                    key={i}
                    ref={i === letters.length - 1 ? lastLetter : null}
                    style={{ animationDelay: i * 38 + 'ms' }}
                  >
                    {letter}
                  </span>
                ))
              : line}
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
        aria-label={typing ? '跳过打字' : '随机下一句'}
      >
        <span className="next">
          <span>{typing ? '跳过' : '下一句'}</span>
          <ChevronsRight size={20} />
        </span>
      </button>
    </div>
  )
}
