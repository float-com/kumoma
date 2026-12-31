import { site } from '../config/site.ts'

export const expressions = {
  default: site.avatar,
  happy: '/images/avatar/kumo-icon-happy.webp',
  surprised: '/images/avatar/kumo-icon-surprised.webp',
  wink: '/images/avatar/kumo-icon-wink.webp',
  reading: '/images/avatar/kumo-icon-reading.webp',
  cozy: '/images/avatar/kumo-icon-cozy.webp',
  pout: '/images/avatar/kumo-icon-pout.webp',
} as const
export type Expression = keyof typeof expressions

export const answers = {
  play: { text: '篮子放在茶屋前啦。接住十二颗胡桃，就够装一篮。', face: 'wink' },
  break: { text: '嘘……偷偷休息一下吧。小胡桃好像又把秋天的果子弄丢了，要不要帮它捡回来呀？', face: 'wink' },
  recent: { text: '我给这篇手记夹了一片叶子。要看看吗？', face: 'reading' },
  resume: { text: '我把这片银杏夹在上次那页了。要接着读，还是去玩一局？', face: 'happy' },
} as const

export const touches = [
  '诶，被你点到啦！这片银杏书签借你夹在代码里吧。',
  '风刚好吹过发梢——今天的代码写得顺手吗？',
  '茶杯还热着呢，写累了就来云隙歇一会儿吧。',
  '愿你平安喜乐，万事胜意呀。',
]

export const poutLine = '喂喂，戳得太快啦！银杏叶都要被你晃掉咯。'
export const relayLine = '原来是你捡到了它！这片秋光我替你收好啦。'

export function visitGreeting(now: Date) {
  const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map((n) => String(n).padStart(2, '0'))
    .join('-')
  let returning = false
  try {
    const previous = localStorage.getItem('kumoma-last-visit')
    if (previous !== day) localStorage.setItem('kumoma-last-visit', day)
    returning = !!previous && /^\d{4}-\d\d-\d\d$/.test(previous) && previous < day
  } catch {
    // 无法保存跨天记录时仍按当前时段问候。
  }
  return returning ? '又来窗边坐啦，茶还是热的。' : greeting(now.getHours())
}

// 访客主动展开话题后才取表情图，深夜和节日首帧也只用原头像。
export function askGreeting(now: Date) {
  const hour = now.getHours()
  if (hour >= 23 || hour < 5)
    return { text: '这么晚还醒着呀，窗边有一盏小灯陪着你。', face: 'cozy' } as const
  if (now.getMonth() === 0 && now.getDate() === 1)
    return { text: '新年快乐！愿你今年写下的故事，都有温暖的开头。', face: 'happy' } as const
  return { text: '想玩一会儿，还是翻翻窗边的手记？', face: 'default' } as const
}

export function greeting(hour: number) {
  if (hour < 5) return '嘘，云朵都睡着了。要不要也歇一会儿？'
  if (hour < 9) return '早呀！第一束光，刚好落在你的茶杯里。'
  if (hour < 13) return '上午好，风把银杏叶吹到窗台上啦。'
  if (hour < 17) return '午后好，来云隙坐坐吧，焙茶刚刚好。'
  if (hour < 19) return '黄昏啦，快看！云边镶了一圈蜂蜜色。'
  return '晚上好，窗边那盏小灯，是给你留的。'
}

export const secretLine = '敲了五下呀！偷偷告诉你，云背后藏着一罐星星。'

// 打字中的 inline-block 不参与中文避头，收尾标点必须随前字一起换行。
export function dialogueUnits(line: string) {
  const units: string[] = []
  for (const letter of line) {
    if (units.length && /[。！？，、；：…」》”）】』〉’]/u.test(letter)) units[units.length - 1] += letter
    else units.push(letter)
  }
  return units
}

// 逐轮完整洗牌。下一句由 pop() 取出，只在轮次交界处避免连续两次相同。
export function dialogueDeck(total: number, previous: number | null, random = Math.random) {
  const deck = Array.from({ length: total }, (_, index) => index)
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[deck[i], deck[j]] = [deck[j], deck[i]]
  }
  if (total > 1 && deck[total - 1] === previous) [deck[0], deck[total - 1]] = [deck[total - 1], deck[0]]
  return deck
}
