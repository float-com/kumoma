import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ArrowUpRight,
  Bookmark,
  BookOpen,
  ChevronsRight,
  Coffee,
  Gamepad2,
  MessageCircleMore,
} from 'lucide-react'
import { site } from '../../config/site'
import { isPersonal } from '../../config/mode'
import { openEasterGame } from '../../lib/easterGame'
import { useRemote } from '../../lib/remote'
import { homeWorks, mergeWorks, workTitle, type WorksData } from '../../lib/showcase'
import {
  answers,
  askGreeting,
  dialogueDeck,
  dialogueUnits,
  expressions,
  poutLine,
  relayLine,
  secretLine,
  touches,
  visitGreeting,
  type Expression,
} from '../../lib/greetings'
import { watchLatestPost, type JournalUpdate, type LatestPost } from '../../lib/latestPost'
import { watchBookmark, type Bookmark as ReadingBookmark } from '../../lib/bookmark'
import { watchLeafRelay } from '../../lib/leafRelay'
import { unlock } from '../../lib/feedback'

const motionOn = () => document.documentElement.dataset.particles !== 'off'
const progressKey = 'kumoma-wind-lines'
const journalLines = {
  loading: '等我翻翻，最新的手记夹在哪一页呢……',
  offline: '暂时没能取到手记，晚些时候再来看看吧。',
  empty: '第一篇手记还在写呢。写好了，我给你夹片银杏叶。',
}
const ordinary = new Set<string>(site.dialogue)
type Question = keyof typeof answers
type Cue = { text: string; face: Expression } & (
  | { kind: 'greeting' | 'live' | 'secret' | 'question' }
  | { kind: 'ordinary'; index: number }
  | { kind: 'reply'; question: Question }
)

function useReading(latestPost?: LatestPost) {
  const [journal, setLatest] = useState<JournalUpdate | undefined>(latestPost)
  const latest = journal && 'href' in journal ? journal : undefined
  const journalState = journal && 'state' in journal ? journal.state : 'loading'
  const [bookmark, setBookmark] = useState<ReadingBookmark | null>(null)
  const [happy, setHappy] = useState(false)
  const resetSmile = useCallback(() => setHappy(false), [])

  useEffect(() => watchLatestPost(setLatest), [])
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const smile = () => {
      setHappy(true)
      clearTimeout(timer)
      timer = setTimeout(() => setHappy(false), 1200)
    }
    function reward(event: Event) {
      // 首访还可能来自 6 秒自动解锁，昼夜与五连击有自己的专属表情。
      if (['wind', 'light', 'signal'].includes((event as CustomEvent).detail.id)) smile()
    }
    let initial = true
    const stop = watchBookmark((value) => {
      setBookmark(value)
      if (value && !initial) smile()
      initial = false
    })
    document.addEventListener('kumoma:achievement', reward)
    return () => {
      clearTimeout(timer)
      stop()
      document.removeEventListener('kumoma:achievement', reward)
    }
  }, [])
  return { latest, journalState, bookmark, happy, resetSmile }
}

export default function AvgDialogueBox({ latestPost }: { latestPost?: LatestPost } = {}) {
  const { latest, journalState, bookmark, happy, resetSmile } = useReading(latestPost)
  const [cue, setCue] = useState<Cue>({
    kind: 'greeting',
    text: '欢迎来到云隙，风把银杏叶送到了窗前。',
    face: 'default',
  })
  const [asking, setAsking] = useState(false)
  const [hasGame, setHasGame] = useState(!isPersonal)
  const trigger = useRef<HTMLButtonElement>(null)
  const previous = useRef(cue)
  const heard = useRef(new Set<string>())
  const last = useRef<number | null>(null)
  const [typing, setTyping] = useState(true)
  const lastLetter = useRef<HTMLSpanElement>(null)
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const taps = useRef({ time: 0, count: 0 })
  const touchIdx = useRef(0)
  const deck = useRef<number[]>([])
  const [failed, setFailed] = useState<Expression[]>([])
  const secret = cue.kind === 'secret'
  const face = happy && cue.face === 'default' && !asking ? 'happy' : cue.face
  const expression = failed.includes(face) ? 'default' : face

  const speak = useCallback(
    (next: Cue) => {
      resetSmile()
      setCue(next)
      setTyping(motionOn())
    },
    [resetSmile],
  )

  const advanceRandom = useCallback(
    (face: Expression = 'default') => {
      if (!deck.current.length) deck.current = dialogueDeck(site.dialogue.length, last.current)
      const index = deck.current.pop()
      if (index === undefined) return
      last.current = index
      setAsking(false)
      speak({ kind: 'ordinary', index, text: site.dialogue[index], face })
    },
    [speak],
  )

  useEffect(() => {
    const text = visitGreeting(new Date())
    setCue({ kind: 'greeting', text, face: 'default' })
    return watchLeafRelay(() => {
      setAsking(false)
      speak({ kind: 'live', text: relayLine, face: 'surprised' })
    })
  }, [speak])

  // 两个热区共用连点计数。第三下吐槽，第四下保留原句，第五下才发放星星罐。
  const tap = useCallback(
    (portrait: boolean, skip = false) => {
      const now = performance.now()
      const count = now - taps.current.time <= 950 ? taps.current.count + 1 : 1
      taps.current = { time: now, count: count === 5 ? 0 : count }
      if (count === 5) {
        setAsking(false)
        speak({ kind: 'secret', text: secretLine, face: 'surprised' })
        unlock('knock')
      } else if (count === 3) {
        setAsking(false)
        speak({ kind: 'live', text: poutLine, face: 'pout' })
      } else if (count < 3) {
        if (portrait && skip) {
          setTyping(false)
          setCue((c) => (c.kind === 'reply' || c.kind === 'question' ? c : { ...c, face: 'wink' }))
        } else if (portrait) {
          advanceRandom('wink')
        } else {
          setAsking(false)
          speak({ kind: 'live', text: touches[touchIdx.current++ % touches.length], face: 'wink' })
        }
      }
    },
    [advanceRandom, speak],
  )

  useEffect(() => {
    const onTap = () => tap(false)
    document.addEventListener('kumoma:kumo-tap', onTap)
    let lastTheme = document.documentElement.dataset.theme
    const observer = new MutationObserver(() => {
      const next = document.documentElement.dataset.theme
      if (!next || next === lastTheme) return
      lastTheme = next
      speak(
        next === 'dark'
          ? { kind: 'live', text: '夜色落下来啦，我把窗边的焙茶灯调暖一点。', face: 'cozy' }
          : { kind: 'live', text: '天亮啦！推开窗，看看云隙漏下的第一缕光。', face: 'default' },
      )
    })
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => {
      document.removeEventListener('kumoma:kumo-tap', onTap)
      observer.disconnect()
    }
  }, [speak, tap])

  const reply = cue.kind === 'reply' ? cue.question : null
  useEffect(() => {
    if (reply === 'resume' && !bookmark) speak({ kind: 'question', ...askGreeting(new Date()) })
  }, [bookmark, reply, speak])

  // 复用橱窗的公开目录信号，展开问句时不额外发起请求。
  useEffect(() => {
    if (!asking || isPersonal) return
    const shelf = document.querySelector?.<HTMLElement>('.game[data-has-playable]')
    if (!shelf) return
    const sync = () => setHasGame(shelf.dataset.hasPlayable === 'true')
    sync()
    const observer = new MutationObserver(sync)
    observer.observe(shelf, { attributes: true, attributeFilter: ['data-has-playable'] })
    return () => observer.disconnect()
  }, [asking])

  // 仅询问试玩时读取当前目录，不给首页和读书话题增加请求。
  const works = useRemote<WorksData>(reply === 'play' ? '/api/works' : '')
  const available = works.data
  // 断网时复用首页正在展示的静态卡带。若首页已隐藏或替换了该示例，不重建旧入口。
  const list = reply !== 'play' || works.loading ? [] : mergeWorks(available).filter((work) =>
    available || document.querySelector?.(`.game-info[data-work="${work.slug}"] button.primary`),
  )
  const game = list.find((work) => work.playable?.play)
  const pick = game ?? (available && homeWorks(available, list).main)
  const line = reply === 'recent' && !latest ? journalLines[journalState]
    : reply !== 'play' ? cue.text
    : works.loading ? (hasGame ? '让我翻翻今天的游戏卡带……' : '让我翻翻今天的作品集……')
    : game ? answers.play.text
    : pick ? `今天想带你看看《${workTitle(pick)}》，要一起去吗？`
    : '来逛逛作品集吧，说不定会有新的发现。'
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

  useEffect(() => {
    if (asking || typing || hovered || focused || secret) return
    const timer = window.setInterval(() => {
      if (!document.hidden && motionOn()) advanceRandom()
    }, 15000)
    return () => clearInterval(timer)
  }, [advanceRandom, asking, typing, hovered, focused, secret])

  function toggle() {
    taps.current.count = 0
    if (asking) {
      if (cue.kind === 'reply' || cue.kind === 'question') {
        resetSmile()
        setCue(previous.current)
        setTyping(false)
      }
      trigger.current?.focus()
    } else {
      previous.current = cue
      speak({ kind: 'question', ...askGreeting(new Date()) })
    }
    setAsking(!asking)
  }

  function choose(question: Question) {
    taps.current.count = 0
    if (question === 'recent' && !latest && !isPersonal) {
      advanceRandom()
      trigger.current?.focus()
      return
    }
    speak({ kind: 'reply', question, ...answers[question] })
  }

  const badgeCode = secret
    ? 'EX'
    : cue.kind === 'ordinary'
      ? String(cue.index + 1).padStart(2, '0')
      : cue.kind === 'greeting'
        ? '00'
        : 'LIVE'

  return (
    <div
      className="dialogue"
      data-typing={typing}
      data-expression={expression}
      onPointerEnter={(event) => setHovered(event.pointerType === 'mouse')}
      onPointerLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false)
      }}
      onKeyDown={(event) => {
        if (asking && event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          toggle()
        }
      }}
    >
      <div className="dialogue-row">
        <button
          type="button"
          onClick={() => tap(true, typing)}
          className="portrait"
          aria-label={typing ? '显示完整台词' : '随机切换角色台词'}
        >
          <img
            key={expression}
            src={expressions[expression]}
            onError={() => {
              if (expression !== 'default') setFailed((list) => [...list, expression])
            }}
            alt=""
            width="60"
            height="60"
          />
        </button>
        <div className="words">
          <div className="dialogue-caption">
            <strong>
              <MessageCircleMore size={15} />
              {site.speaker}
              <span>// {badgeCode}</span>
            </strong>
            <button
              ref={trigger}
              className="ask-kumo"
              type="button"
              aria-expanded={asking}
              aria-controls="kumo-questions"
              onClick={toggle}
            >
              {asking ? '收起' : '问问 Kumo'}
            </button>
          </div>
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
            if (typing) setTyping(false)
            else advanceRandom()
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
      <div id="kumo-questions" hidden={!asking}>
        {asking && (
          <>
            <div className="kumo-topics" role="group" aria-label="选择话题">
              <button type="button" aria-pressed={reply === 'play'} onClick={() => choose('play')}>
                <Gamepad2 size={16} />
                {hasGame ? '想玩一会' : '有什么推荐作品'}
              </button>
              <button type="button" aria-pressed={reply === 'recent'} onClick={() => choose('recent')}>
                <BookOpen size={16} />
                最近写了什么
              </button>
              {bookmark && (
                <button type="button" aria-pressed={reply === 'resume'} onClick={() => choose('resume')}>
                  <Bookmark size={16} />
                  接着上次读
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  taps.current.count = 0
                  advanceRandom()
                  trigger.current?.focus()
                }}
              >
                <MessageCircleMore size={16} />
                随便聊聊
              </button>
              <button type="button" aria-pressed={reply === 'break'} onClick={() => choose('break')}>
                <Coffee size={16} />
                今天想摸鱼一下……
              </button>
            </div>
            {reply && (
              <div className="kumo-reply">
                {reply === 'break' && (
                  <button type="button" className="btn primary cut" onClick={openEasterGame}>
                    <Gamepad2 size={16} />开始摸鱼
                  </button>
                )}
                {reply === 'play' && game?.playable ? (
                  <>
                    <a
                      className="btn primary cut"
                      href={game.playable.play}
                      onClick={(event) => {
                        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
                        const play = document.querySelector<HTMLButtonElement>(
                          `.game-info[data-work="${game.slug}"] button.primary:enabled`,
                        )
                        if (play) {
                          event.preventDefault()
                          play.click()
                        }
                      }}
                    >
                      立即试玩
                    </a>
                    <a href={game.href}>
                      {workTitle(game)} · 看作品详情
                      <ArrowUpRight size={15} />
                    </a>
                  </>
                ) : reply === 'play' && !works.loading && (
                  <a className="btn primary cut" href={pick?.href ?? '/works/'}>
                    {pick ? '去看看主推作品' : '逛逛作品集'}
                    <ArrowUpRight size={15} />
                  </a>
                )}
                {reply === 'recent' && (
                  <a href={latest?.href ?? '/blog/'}>
                    {latest?.title ?? '去博客看看'}
                    <ArrowUpRight size={15} />
                  </a>
                )}
                {reply === 'resume' && bookmark && (
                  <a href={bookmark.href}>
                    {bookmark.title}
                    {bookmark.headingText && ` · ${bookmark.headingText}`}
                    <ArrowUpRight size={15} />
                  </a>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
