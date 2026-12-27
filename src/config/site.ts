// 个人资料为示例。发布前把 url 改为实际站点根地址，RSS 和站点地图将自动使用它。
export const site = {
  name: '云隙',
  brand: 'KUMOMA',
  subtitle: '雲間の光',
  url: 'https://example.com',
  nickname: '云隙',
  slogan: '写几行代码，画一片会发光的云。',
  bio: '用 Python 和 Java 写服务，用 C++ 练算法。也做独立游戏，画一点像素画。',
  tags: ['独立游戏', '算法竞赛', '全栈开发'],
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
    description: '来自云隙（KUMOMA）的Python、Java、C++ 与独立游戏开发手记。',
  },
  healthCheckUrl: '/api/health',
  node: { cpu: '2 核', memory: '4 GB', stack: ['Python', 'FastAPI', 'SQLite'] },
  now: {
    focus: '独立游戏原型迭代中',
    progress: 75,
    game: '星露谷物语',
    gameProgress: 62,
    anime: '葬送的芙莉莲',
    stars: 5,
    bgm: '云隙晨光',
    audio: '/audio/komorebi.m4a',
  },
  // 六条轴，前五条为核心技能，最后一条为自定义维度。数值范围 0–100。
  skills: [
    { name: 'Python', value: 90 },
    { name: '游戏开发', value: 82 },
    { name: '全栈', value: 86 },
    { name: '美术素材', value: 68 },
    { name: '算法', value: 78 },
    { name: '写作', value: 72 },
  ],
  timeline: [
    ['2026', '云隙初见', '把散落的开发笔记整理成册，也给游戏原型添了一个可以随时试玩的小窗口。'],
    ['2025', '后端与小服务器', '练习用 Python 和 Java 写接口，把 FastAPI 部署到双核服务器上。'],
    ['2024', '第一张像素地图', '从一个 16 × 16 的图块开始，练习把脑海里的场景画成能走进去的世界。'],
  ],
  friends: [
    { name: 'Astro', url: 'https://astro.build/', description: '云隙的静态站点框架' },
    { name: 'Python', url: 'https://www.python.org/', description: '从小脚本到后端服务' },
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
  ['技术博客', '/blog/'],
  ['关于', '/about/'],
  ['简历', '/resume/'],
]

export const moreLinks = [
  ['关于我 · 留言', '/about/#guestbook', '个人档案与暖茶留言笺'],
  ['碎碎念动态', '/notes/', '日常开发与灵感微记录'],
  ['素材画廊', '/assets/', '自制插画、像素与界面素材'],
  ['云隙写作台', '/studio/', '在线 Markdown 创作与图床'],
] as const
