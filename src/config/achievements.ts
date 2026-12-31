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
  {
    id: 'slacker',
    hidden: true,
    name: '秋日摸鱼专家',
    hint: '和窗边的向导聊聊，或去逗一逗落叶间的小松鼠。',
    detail: '偶尔偷个懒，也能捡到秋天呢。',
  },
] as const

export type AchievementId = (typeof achievements)[number]['id']
export const achievementKey = 'kumoma-achievements'
export const publicAchievements = achievements.filter((badge) => !('hidden' in badge && badge.hidden))

// 纪念笺跟随原来的成就 ID 解锁，无需为旧访客迁移或另存一份进度。
export const keepsakes = {
  arrival: { name: '窗框小印', quote: '风把你送到这一页。' },
  wind: { name: '对话笺', quote: '这几句话，我替你收好了。' },
  night: { name: '灯下剪影', quote: '给你留的那盏灯亮了。' },
  signal: { name: '小信封', quote: '收到。隔着云也能听见。' },
  light: { name: '卡带票根', quote: '把刚才的光收进口袋。' },
  knock: { name: '星星罐', quote: '再小声一点，它们快醒了。' },
  slacker: { name: '秋日胡桃印', quote: '偶尔偷个懒，也能捡到秋天呢。' },
} as const satisfies Record<AchievementId, { name: string; quote: string }>
