import { isPersonal } from './mode.ts'

// 构建时可设置 PUBLIC_HERO_MEDIA_BASE=https://cdn.example.com，默认随静态站发布。
const mediaBase = (import.meta.env?.PUBLIC_HERO_MEDIA_BASE ?? '').trim().replace(/\/+$/, '')
export const heroStage = {
  dayVideo: mediaBase + '/videos/kumo-hero-day.mp4',
  nightVideo: mediaBase + '/videos/kumo-hero-night.mp4',
  dayPoster: mediaBase + '/images/hero/kumo-hero-day-poster.webp',
  nightPoster: mediaBase + '/images/hero/kumo-hero-night-poster.webp',
}

type StackRow = readonly (readonly [label: string, tone: 'amber' | 'sage' | 'gold'])[]

// 个人资料为示例。发布前把 url 改为实际站点根地址，RSS 和站点地图将自动使用它。
export const site = {
  // 站点标识与公开域名
  name: '云隙',
  brand: 'KUMOMA',
  subtitle: '雲間の光',
  url: 'https://example.com',
  // 作者名片 · 首页与关于页共用
  nickname: '云隙',
  slogan: '写几行代码，画一片会发光的云。',
  bio: '用 Python 和 Java 写服务，用 C++ 练算法。也做独立游戏，画一点像素画。',
  tags: ['独立游戏', '算法竞赛', '全栈开发'],
  // 看板角色与对白
  character: '/images/avatar/kumo.webp', // 留空时自动切换到内置的矢量纸偶
  stage: '/images/placeholders/cloudlight.svg',
  avatar: '/images/avatar/kumo-icon.webp',
  speaker: '云隙 · Kumo',
  dialogue: [
    '欢迎来到云隙。风刚好，坐下来晒会儿太阳吧。',
    '接住了！这片银杏，送给你做书签吧。',
    '听，风铃响了。云后面又漏下了一小束光。',
    '天色慢慢暗了，我给你留一盏窗边的灯。',
    '愿你今天平安喜乐，手里的代码一遍就过。',
    '茶壶冒着轻烟，写累了就抬头看看窗外的云吧。',
    '慢一点也没关系，好风景总是留给肯停下的人。',
    '阳光穿过银杏叶的时候，整间屋子都会变暖。',
    '把烦恼折成纸船，顺着晚风轻轻放走吧。',
    '每一行认真写下的代码，都会在未来悄悄发光。',
    '风一吹，满院子都是碎金子一样的秋光。',
    '不用急着赶路，云隙这里永远有一杯热焙茶。',
    '愿你三冬暖，愿你春不寒，岁岁皆平安。',
    '偶尔卡壳也别皱眉，喝口水，灵感也许正在路上。',
    '云层再厚，也总有一道光会温柔地落下来。',
    '你看，银杏叶打着旋儿落地，像给大地寄了封信。',
    '今日风轻云淡，正适合做一件让自己开心的小事。',
    '山海虽然很远，但每迈出一步都在靠近。',
    '星光不问赶路人，时光会记得你的每一次专注。',
    '窗外起风了，记得添件衣裳，照顾好自己呀。',
    '生活不必处处惊艳，安暖自在就已经很好啦。',
    '我把今天的晚霞藏进了杯底，留着陪你加班。',
    '所有慢慢蓄力的日子，终会开出温柔的花。',
    '键盘敲累了就歇歇手，听一首《云隙晨光》吧。',
    '人间烟火气，最抚凡人心；茶暖，心也暖。',
    '愿你所念皆如愿，所行皆坦途，所遇皆温柔。',
    '有空常来坐坐，这里存着风声、像素画和热茶。',
    '哪怕是极小的进步，也值得给自己鼓一次掌。',
    '云边镶了一圈蜜糖色，今天也是值得珍藏的一天。',
    '心怀暖阳的人，走到哪里都会自带微光。',
    '树影轻轻摇晃，时间在这里好像变慢了一点点。',
    '别忘了抬头看天，今晚的星星也许比昨天更亮。',
  ],
  // 公开联系方式、项目仓库与订阅介绍
  links: {
    github: 'https://github.com/float-com',
    repository: 'https://github.com/float-com/kumoma',
    bilibili: 'https://space.bilibili.com/',
    csdn: 'https://blog.csdn.net/',
    email: isPersonal ? '' : 'hello@example.com',
  },
  rss: {
    title: '云隙 · KUMOMA 技术博客',
    description: '来自云隙（KUMOMA）的Python、Java、C++ 与独立游戏开发手记。',
  },
  // 服务节点与补给站初始值，在线近况由写作台维护
  healthCheckUrl: '/api/health',
  node: { cpu: '2 核', memory: '4 GB', stack: ['Python', 'FastAPI', 'SQLite'] },
  now: {
    focus: isPersonal ? '' : '独立游戏原型迭代中',
    progress: isPersonal ? 0 : 75,
    game: isPersonal ? '' : '星露谷物语',
    gameProgress: isPersonal ? 0 : 62,
    anime: isPersonal ? '' : '葬送的芙莉莲',
    stars: isPersonal ? 1 : 5,
    bgm: '云隙晨光',
    audio: '/audio/komorebi.m4a',
  },
  // 关于页 · 技术栈上下两排、技能雷达与开发足迹
  techStack: [
    [
      ['Python', 'amber'], ['FastAPI', 'sage'], ['Java', 'amber'], ['Spring Boot', 'sage'],
      ['C++ / STL', 'gold'], ['SQLite WAL', 'sage'], ['Linux / Nginx', 'gold'],
    ],
    [
      ['Astro 5', 'amber'], ['React 19', 'gold'], ['TypeScript', 'sage'], ['Tailwind CSS', 'amber'],
      ['Canvas 2D', 'gold'], ['Godot', 'sage'], ['Git / CI', 'amber'],
    ],
  ] as const satisfies readonly [StackRow, StackRow],
  // 六条轴，前五条为核心技能，最后一条为自定义维度。数值范围 0–100。
  skills: [
    { name: 'Python', value: 90 },
    { name: '游戏开发', value: 82 },
    { name: '全栈', value: 86 },
    { name: '美术素材', value: 68 },
    { name: '算法', value: 78 },
    { name: '写作', value: 72 },
  ],
  timeline: isPersonal ? [] : [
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
