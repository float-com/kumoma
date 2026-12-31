import { isPersonal } from './mode.ts'

export interface Note {
  id: string
  date: string
  tag: string
  content: string
  mood: string
  image?: string
  link?: string
}

// 示例动态。日期使用 ISO 格式，时间轴与首页都取最新一条。
const entries: Note[] = isPersonal ? [] : [
  {
    id: 'ginkgo-breeze',
    date: '2026-12-18T16:42:00+08:00',
    tag: '建站日常',
    mood: '放晴',
    content: '把 Kumo 背后的云往右挪了一点，刚好让一束光落在发梢。今天最费时间的改动，只有几像素。',
    image: '/images/placeholders/cloudlight.svg',
    link: '/assets/#kumo',
  },
  {
    id: 'basket-edge',
    date: '2026-12-13T21:08:00+08:00',
    tag: '独立游戏',
    mood: '有点上头',
    content: '把篮子边缘的接取范围放宽了一点。原本只打算测三局，回过神来，窗边那杯茶已经凉了。',
    image: '/images/demos/harvest.webp',
    link: '/works/xiaohutao/',
  },
  {
    id: 'proxy-slash',
    date: '2026-12-07T10:25:00+08:00',
    tag: 'Rust',
    mood: '松了口气',
    content:
      '前端能打开，健康检查却一直报 404。对着 Axum 的请求日志看了半天，最后在反向代理的末尾补上了一个斜杠。',
    link: '/blog/rust-2c4g/',
  },
  {
    id: 'sound-off',
    date: '2026-12-02T19:16:00+08:00',
    tag: '建站日常',
    mood: '慢悠悠',
    content: '录了一小段像风铃的按键音，调到刚好能听清的音量。默认还是留着安静，想听的时候再打开。',
  },
]
export const notes = entries.sort((a, b) => Date.parse(b.date) - Date.parse(a.date))
