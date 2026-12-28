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
