export const achievements = [
  { id: 'arrival', name: '云间初遇', hint: '在云隙停一会儿，或试着点一点。', detail: '欢迎来到云隙。' },
  {
    id: 'wind',
    name: '倾听风声',
    hint: '累计听 3 句不同的 Kumo 普通台词。',
    detail: '已听过 3 句不同的普通台词，风声也有了回音。',
  },
  { id: 'night', name: '夜访云隙', hint: '试着切换一次昼夜。', detail: '看过云隙的另一种光。' },
  {
    id: 'signal',
    name: '信号接通',
    hint: '打开搜索，或复制联系方式、体验账号。',
    detail: '收到了来自远方的信号。',
  },
  { id: 'light', name: '光影拾遗', hint: '试玩游戏，或点开一张素材大图。', detail: '收藏了一片光影。' },
  {
    id: 'knock',
    name: '轻叩云扉',
    hint: '试着在 Kumo 的头像上敲几下。',
    detail: '听到了藏在云后的悄悄话。',
  },
] as const

export type AchievementId = (typeof achievements)[number]['id']
export const achievementKey = 'kumoma-achievements'
