// 除 GitHub 外均为示例。发布前把 url 改为实际站点根地址，RSS 和站点地图将自动使用它。
export const site = {
  name: '胡桃工坊',
  brand: 'HU-ATELIER',
  url: 'https://example.com',
  nickname: '胡桃',
  slogan: '在代码与画笔之间，搭一间自己的小工坊。',
  bio: '独立游戏开发者，喜欢 Rust、像素画和热茶。这里收藏我的游戏原型、技术笔记和手作素材。',
  tags: ['游戏开发', 'Rust', '全栈开发'],
  character: '/images/avatar/walnut.webp', // 留空时自动切换到内置的矢量纸偶
  stage: '/images/placeholders/teahouse.svg',
  avatar: '/images/avatar/avatar.webp',
  speaker: '小胡桃',
  dialogue: [
    '欢迎来到胡桃工坊，先坐下来喝杯热茶吧！',
    '窗外的银杏又落了，要不要一起去捡几颗胡桃？',
    '今天的卡带已经插好了，点开就能试玩哦。',
    '写累了就听听风铃吧，下一行代码可以等一等。',
  ],
  links: {
    github: 'https://github.com/float-com',
    repository: 'https://github.com/float-com/hu-atelier',
    bilibili: 'https://space.bilibili.com/',
    csdn: 'https://blog.csdn.net/',
    email: 'hello@example.com',
  },
  rss: { title: '胡桃工坊 · 技术博客', description: '独立游戏、Rust 与全栈开发手记' },
  // 留空时只展示静态待机状态。配置后在浏览器内请求，跨域时需服务端允许访问。
  rustHealthCheckUrl: '',
  node: { cpu: '2 核', memory: '4 GB', stack: ['Rust', 'Axum', 'Tokio'] },
  now: {
    focus: '小胡桃 Demo 迭代中',
    progress: 75,
    game: '星露谷物语',
    gameProgress: 62,
    anime: '葬送的芙莉莲',
    stars: 5,
    bgm: '木漏れ日',
    audio: '/audio/komorebi.wav',
  },
  // 六条轴，前五条为核心技能，最后一条为自定义维度。数值范围 0–100。
  skills: [
    { name: 'Rust', value: 90 },
    { name: '游戏开发', value: 82 },
    { name: '全栈', value: 86 },
    { name: '美术素材', value: 68 },
    { name: '架构', value: 78 },
    { name: '写作', value: 72 },
  ],
  timeline: [
    ['2026', '胡桃工坊开张', '把散落的开发笔记搬到这里，也给小胡桃做了一张能直接试玩的卡带。'],
    ['2025', '后端与小服务器', '在一台双核小服务器上尝试用 Rust 写服务，记录部署和排障的过程。'],
    ['2024', '第一张像素地图', '从一个 16 × 16 的图块开始，练习把脑海里的场景画成能走进去的世界。'],
  ],
  friends: [
    { name: 'Astro', url: 'https://astro.build/', description: '工坊的静态站点框架' },
    { name: 'Rust', url: 'https://www.rust-lang.org/', description: '系统开发的好伙伴' },
  ],
  giscus: {
    enabled: false,
    repo: 'float-com/hu-atelier',
    repoId: '',
    category: 'Announcements',
    categoryId: '',
  },
}

export const character = site.character || '/images/placeholders/tea-girl.svg'

export const navigation = [
  ['首页', '/'],
  ['作品集', '/works/'],
  ['素材库', '/assets/'],
  ['技术博客', '/blog/'],
  ['关于', '/about/'],
]
