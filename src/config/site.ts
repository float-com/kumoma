// 个人资料为示例。发布前把 url 改为实际站点根地址，RSS 和站点地图将自动使用它。
export const site = {
  name: '云隙',
  brand: 'KUMOMA',
  subtitle: '雲間の光',
  url: 'https://example.com',
  nickname: '云隙',
  slogan: '写几行代码，画一片会发光的云。',
  bio: '独立游戏开发者，喜欢 Rust、像素画和热茶。这里收录我的游戏原型、技术笔记和手绘素材。',
  tags: ['游戏开发', 'Rust', '全栈开发'],
  character: '/images/avatar/kumo.webp', // 留空时自动切换到内置的矢量纸偶
  stage: '/images/placeholders/cloudlight.svg',
  avatar: '/images/avatar/kumo-icon.webp',
  speaker: '云隙 · Kumo',
  dialogue: [
    '欢迎来到云隙。风刚好，坐下来晒会儿太阳吧。',
    '接住了！这片银杏，送给你做书签吧。',
    '听，风铃响了。云后面又漏下了一小束光。',
    '天色慢慢暗了，我给你留一盏窗边的灯。',
  ],
  links: {
    github: 'https://github.com/float-com',
    repository: 'https://github.com/float-com/kumoma',
    bilibili: 'https://space.bilibili.com/',
    csdn: 'https://blog.csdn.net/',
    email: 'hello@example.com',
  },
  rss: {
    title: '云隙 · KUMOMA 技术博客',
    description: '来自云隙（KUMOMA）的独立游戏、Rust 与全栈开发手记。',
  },
  // 留空时只展示静态待机状态。配置后在浏览器内请求，跨域时需服务端允许访问。
  rustHealthCheckUrl: '',
  node: { cpu: '2 核', memory: '4 GB', stack: ['Rust', 'Axum', 'Tokio'] },
  now: {
    focus: '独立游戏原型迭代中',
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
    ['2026', '云隙初见', '把散落的开发笔记整理成册，也给游戏原型添了一个可以随时试玩的小窗口。'],
    ['2025', '后端与小服务器', '在一台双核小服务器上尝试用 Rust 写服务，记录部署和排障的过程。'],
    ['2024', '第一张像素地图', '从一个 16 × 16 的图块开始，练习把脑海里的场景画成能走进去的世界。'],
  ],
  friends: [
    { name: 'Astro', url: 'https://astro.build/', description: '云隙的静态站点框架' },
    { name: 'Rust', url: 'https://www.rust-lang.org/', description: '系统开发的好伙伴' },
  ],
  giscus: {
    enabled: false,
    repo: 'float-com/kumoma',
    repoId: '',
    category: 'Announcements',
    categoryId: '',
  },
}

export const character = site.character || '/images/placeholders/kumo.svg'

export const navigation = [
  ['首页', '/'],
  ['作品集', '/works/'],
  ['素材库', '/assets/'],
  ['技术博客', '/blog/'],
  ['动态', '/notes/'],
  ['纸笺', '/guestbook/'],
  ['关于', '/about/'],
]
