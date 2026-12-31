import { isPersonal } from './mode.ts'

// 将 PDF 按栏目填进这里。核实时间与名次后再将 sample 改成 false。
export interface Experience {
  title: string
  role: string
  period: string
  stack: string[]
  summary: string
  highlights: string[]
  projectSlug?: string
  demoUrl?: string
  sourceUrl?: string
}

export const skillLevels = ['了解', '熟悉', '熟练', '深入'] as const

export interface Resume {
  sample: boolean
  name: string
  headline: string
  intro: string
  meta: { location: string; status: string; email: string; github: string }
  pdfUrl: string
  education: { school: string; degree: string; period: string; focus: string }[]
  awards: {
    title: string
    result: string
    year: string
    tone: 'gold' | 'sage'
    emblem?: 'trophy' | 'medal' | 'game'
  }[]
  skillGroups: {
    title: string
    skills: { name: string; level: (typeof skillLevels)[number] }[]
  }[]
  experiences: Experience[]
  timeline: { year: string; event: string }[]
}

export const resume: Resume = isPersonal ? {
  sample: false, name: '', headline: '', intro: '', pdfUrl: '',
  meta: { location: '', status: '', email: '', github: '' },
  education: [], awards: [], skillGroups: [], experiences: [], timeline: [],
} : {
  sample: true,
  name: '云隙',
  headline: '后端开发 / 独立游戏开发',
  intro: '用 Python 和 Java 构建服务，在 C++ 竞赛中练习算法。喜欢把一个小点子做成能亲手玩的游戏。',
  meta: {
    location: '杭州 · 可远程',
    status: '本科在读',
    email: '', // 填写可公开的联系邮箱后，自动显示邮件与复制按钮。
    github: 'https://github.com/float-com',
  },
  pdfUrl: '', // 文件放在 public/files/resume.pdf 后填 '/files/resume.pdf'。
  education: [
    {
      school: '示例大学',
      degree: '计算机科学与技术 · 本科',
      period: '2023.09 — 2027.06',
      focus: '数据结构与算法、操作系统、计算机网络、数据库原理',
    },
  ],
  awards: [
    { year: '2026', title: '蓝桥杯 · C++ 组', result: '省赛二等奖', tone: 'gold', emblem: 'trophy' },
    { year: '2025', title: '校园程序设计竞赛', result: '团队一等奖', tone: 'sage' },
    { year: '2025', title: '独立游戏创作赛', result: '玩法创意奖', tone: 'gold', emblem: 'game' },
  ],
  skillGroups: [
    {
      title: '编程与算法',
      skills: [
        { name: 'Python', level: '熟练' },
        { name: 'Java', level: '熟悉' },
        { name: 'C++ / STL', level: '熟练' },
      ],
    },
    {
      title: 'Web 全栈',
      skills: [
        { name: 'FastAPI / SQLite', level: '熟练' },
        { name: 'Spring Boot', level: '熟悉' },
        { name: 'React / TypeScript', level: '熟悉' },
      ],
    },
    {
      title: '游戏与工具',
      skills: [
        { name: 'Canvas 2D', level: '熟练' },
        { name: 'Godot', level: '了解' },
        { name: 'Git / Linux', level: '熟悉' },
      ],
    },
  ],
  // 填 projectSlug 复用作品的试玩、详情和源码地址。站外项目可单填 demoUrl 和 sourceUrl。
  experiences: [
    {
      title: '云隙 · 个人创作站',
      role: '全栈开发',
      period: '2026',
      stack: ['Python', 'FastAPI', 'SQLite', 'Astro'],
      summary: '把静态作品集与在线写作台接在一起。文章发布后即可阅读和订阅，无需重建前端。',
      highlights: [
        '用 SQLite 的在线备份生成数据库快照，同时导出 Markdown 原稿。',
        '粘贴图片时自动校正方向、缩放并转成 WebP，保留 GIF 动画。',
      ],
      demoUrl: '/',
      sourceUrl: 'https://github.com/float-com/kumoma',
    },
    {
      title: '秋日拾果记',
      role: '独立开发',
      period: '2025 — 2026',
      stack: ['HTML5 Canvas', 'JavaScript'],
      summary: '为接果实小游戏实现掉落、碰撞与回弹反馈。用同一套坐标处理键盘、鼠标和触屏输入。',
      highlights: [
        '以帧间隔计算移动距离，让不同刷新率下的速度保持一致。',
        '将果实半径纳入碰撞范围，修正擦过篮口却未判定接住的问题。',
      ],
      projectSlug: 'xiaohutao',
    },
    {
      title: '墨迹搬运工',
      role: '工具开发',
      period: '2025',
      stack: ['Node.js', 'Markdown'],
      summary: '批量整理 CSDN 导出的文章，提取元数据并归档插图。重复执行时跳过已有文章，保留本地修订。',
      highlights: ['区分代码围栏与正文中的图片引用，对同篇文章里的重复资源只下载一次。'],
      projectSlug: 'ink-porter',
    },
  ],
  timeline: [
    { year: '2024', event: '从 C++ 算法训练开始，整理图论与动态规划题解。' },
    { year: '2025', event: '尝试独立开发，完成第一个触屏可玩的 Canvas 原型。' },
    { year: '2026', event: '用 FastAPI 搭建写作台，把项目和开发手记放到同一站点。' },
  ],
}
