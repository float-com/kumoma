import { unlock } from '../../lib/feedback'
import { useEffect, useState } from 'react'
import { Moon, Sparkles, Sun } from 'lucide-react'

function save(key: string, value: string) {
  document.documentElement.setAttribute('data-' + key, value)
  try {
    localStorage.setItem('kumoma-' + key, value)
  } catch {
    /* 无存储权限时仅本页生效 */
  }
}

export default function Preferences() {
  const [dark, setDark] = useState(false)
  const [ambient, setAmbient] = useState(true)
  const [reduce, setReduce] = useState(false)
  useEffect(() => {
    const { theme, particles } = document.documentElement.dataset
    setDark(theme === 'dark')
    setAmbient(particles !== 'off')
    const mq = matchMedia('(prefers-reduced-motion: reduce)')
    const update = () => setReduce(mq.matches)
    update()
    mq.addEventListener('change', update)
    return () => mq.removeEventListener('change', update)
  }, [])
  return (
    <>
      <button
        className="icon-button ambience"
        title={reduce ? '系统已减少动态效果' : '银杏氛围'}
        aria-label="银杏氛围"
        disabled={reduce}
        aria-pressed={ambient && !reduce}
        onClick={() => {
          save('particles', ambient ? 'off' : 'on')
          setAmbient(!ambient)
        }}
      >
        <Sparkles size={19} />
      </button>
      <button
        className="icon-button"
        aria-label="切换日夜主题"
        aria-pressed={dark}
        title={dark ? '切换日间' : '切换夜间'}
        onClick={() => {
          save('theme', dark ? 'light' : 'dark')
          setDark(!dark)
          unlock('night')
        }}
      >
        {dark ? <Sun size={19} /> : <Moon size={19} />}
      </button>
    </>
  )
}
