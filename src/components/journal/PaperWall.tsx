import { useEffect, useRef, useState, type SubmitEvent } from 'react'
import { Bell, Leaf, LockKeyhole, Send, X } from 'lucide-react'
import { moods, paperKey, parsePapers, type Paper } from '../../lib/papers'
import { notify } from '../../lib/feedback'

const samples: Paper[] = [
  {
    id: 'leaf',
    name: '远山',
    mood: '晴朗',
    message: '路过捡到一片银杏。夹进书里，等下个秋天再翻开。',
    date: '2026-12-16',
  },
  {
    id: 'game',
    name: '白露',
    mood: '打气',
    message: '终于接满一篮了！小松鼠落地时，尾巴还会抖一下。',
    date: '2026-12-11',
  },
  {
    id: 'rust',
    name: '木子',
    mood: '松弛',
    message: '跟着手记把服务跑起来了。今晚可以早点关电脑啦。',
    date: '2026-12-07',
  },
  {
    id: 'tea',
    name: '南窗',
    mood: '想喝茶',
    message: '窗外刚下过雨，耳机里是这里的风铃。要不要续一杯焙茶？',
    date: '2026-12-01',
  },
]

function PaperCard({ paper, remove }: { paper: Paper; remove?: () => void }) {
  return (
    <li className="pinned-note">
      <article className="paper cut">
        <header>
          <span className="note-mood">
            <Leaf size={14} />
            {paper.mood}
          </span>
          {remove ? (
            <button
              type="button"
              className="icon-button"
              aria-label={`删除${paper.name}的本地纸笺`}
              title="删除本地纸笺"
              onClick={remove}
            >
              <X size={16} />
            </button>
          ) : (
            <small>示例</small>
          )}
        </header>
        <p>{paper.message}</p>
        <footer>
          <strong>{paper.name}</strong>
          <time dateTime={paper.date}>{paper.date.slice(5).replace('-', ' / ')}</time>
        </footer>
      </article>
    </li>
  )
}

export default function PaperWall({ local }: { local: boolean }) {
  const [mine, setMine] = useState<Paper[]>([])
  const [mood, setMood] = useState<string>(moods[0])
  const [length, setLength] = useState(0)
  const [error, setError] = useState('')
  const [ready, setReady] = useState(false)
  const wall = useRef<HTMLUListElement>(null)
  useEffect(() => {
    if (!local) return
    function read() {
      try {
        setMine(parsePapers(localStorage.getItem(paperKey)))
        setError('')
      } catch {
        setError('无法读取本机纸笺，请检查浏览器的存储权限或本地数据。')
      }
    }
    read()
    setReady(true)
    function sync(event: StorageEvent) {
      if (event.key === paperKey || !event.key) read()
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [local])

  function save(change: (papers: Paper[]) => Paper[]) {
    try {
      const updated = change(parsePapers(localStorage.getItem(paperKey)))
      localStorage.setItem(paperKey, JSON.stringify(updated))
      setMine(updated)
      setError('')
      return true
    } catch {
      setError('这次修改未能保存。请检查浏览器的存储权限和剩余空间。')
      notify('本机存储不可用', 'warning')
      return false
    }
  }
  function post(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    const name = String(data.get('name') || '').trim()
    const message = String(data.get('message') || '').trim()
    if (!name || !message || name.length > 16 || message.length > 96) {
      setError('请填写昵称和一句话，不能只写空格。')
      return
    }
    const now = new Date()
    const date = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
    const paper = { id: Date.now().toString(36), name, mood, message, date }
    if (!save((existing) => [paper, ...existing])) return
    form.reset()
    setMood(moods[0])
    setLength(0)
    notify('纸笺已挂上风铃', 'note', '仅保存在这台设备的当前浏览器里。')
    requestAnimationFrame(() => {
      wall.current?.focus({ preventScroll: true })
      wall.current?.firstElementChild?.scrollIntoView({
        block: 'center',
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
      })
    })
  }
  return (
    <>
      <div className="section-head wall-head">
        <h2 id="wall-title">
          <Bell size={20} />
          风铃纸笺
        </h2>
        <span className="mono">
          示例 {samples.length} {local && ` · 本机 ${mine.length}`}
        </span>
      </div>
      <ul ref={wall} tabIndex={-1} aria-labelledby="wall-title" className="paper-wall">
        {mine.map((p) => (
          <PaperCard
            key={p.id}
            paper={p}
            remove={() => {
              if (save((entries) => entries.filter((entry) => entry.id !== p.id)))
                notify('已取下这张本地纸笺', 'note')
            }}
          />
        ))}
        {samples.map((p) => (
          <PaperCard key={p.id} paper={p} />
        ))}
      </ul>
      {local && (
        <section className="panel paper-desk" id="post">
          <div>
            <div className="code-label">
              <b>POST.02</b>
              <span>//</span>LOCAL ONLY
            </div>
            <h2>留一张纸笺</h2>
            <strong className="note-mood">
              <LockKeyhole size={15} />
              本地预览模式
            </strong>
            <p>
              只有这台设备的当前浏览器能看到你的纸笺。启用 Giscus 或接入 Rust
              服务后，新留言可公开展示。本地纸笺不会自动上传。
            </p>
          </div>
          <form onSubmit={post}>
            <label className="nickname">
              昵称
              <input
                required
                name="name"
                maxLength={16}
                placeholder="怎么称呼你？"
                autoComplete="nickname"
              />
            </label>
            <fieldset>
              <legend>此刻心情</legend>
              <div className="tags">
                {moods.map((t) => (
                  <button
                    key={t}
                    type="button"
                    className="chip"
                    aria-pressed={t === mood}
                    onClick={() => setMood(t)}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </fieldset>
            <label className="message">
              一句话
              <textarea
                required
                name="message"
                maxLength={96}
                rows={3}
                placeholder="把今天的小事，留给下一阵风……"
                onChange={(event) => setLength(event.currentTarget.value.length)}
              />
            </label>
            <div className="section-head">
              <span className="mono">{length} / 96</span>
              <button className="btn primary cut" type="submit" disabled={!ready}>
                <Send size={16} />
                投递纸笺
              </button>
            </div>
            {error && (
              <p className="desk-error" role="alert">
                {error}
              </p>
            )}
          </form>
        </section>
      )}
    </>
  )
}
