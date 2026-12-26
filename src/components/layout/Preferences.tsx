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

// 顶栏和写作画布共用主题偏好，切换后两个按钮都跟随根节点。
export function ThemeToggle() {
  const [dark, setDark] = useState(false)
  useEffect(() => {
    const root = document.documentElement
    const sync = () => setDark(root.dataset.theme === 'dark')
    sync()
    const observer = new MutationObserver(sync)
    observer.observe(root, { attributes: true, attributeFilter: ['data-theme'] })
    return () => observer.disconnect()
  }, [])
  return (
    <button
      type="button"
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
  )
}

export default function Preferences() {
  const [ambient, setAmbient] = useState(true)
  useEffect(() => {
    const { particles } = document.documentElement.dataset
    setAmbient(particles !== 'off')
  }, [])
  return (
    <>
      <button
        className="icon-button ambience"
        title={ambient ? '关闭动效与银杏氛围' : '开启动效与银杏氛围'}
        aria-label="银杏氛围"
        aria-pressed={ambient}
        onClick={() => {
          save('particles', ambient ? 'off' : 'on')
          setAmbient(!ambient)
        }}
      >
        <Sparkles size={19} />
      </button>
      <ThemeToggle />
    </>
  )
}
