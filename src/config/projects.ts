export const kinds = { game: '游戏 Demo', rust: 'Rust 系统', fullstack: '全栈项目', tool: '个人工具' }
export type Kind = keyof typeof kinds

export interface Project {
  slug: string
  kind: Kind
  name: string
  subtitle: string
  summary: string
  cover: string
  screenshots: { src: string; alt: string }[]
  tags: string[]
  highlights: [string, string][]
  review: string
  version?: string
  engine?: string
  play?: string
  download?: string
  controls?: [string, string][]
  frontend?: string[]
  backend?: string[]
  demoCredentials?: { username: string; password: string }
  url?: string
}

export const projects: Project[] = [
  {
    slug: 'xiaohutao',
    kind: 'game',
    name: '小胡桃',
    subtitle: '秋日拾果记',
    summary: '秋风吹过山间茶屋，陪小松鼠接住树上掉落的胡桃，攒够一篮秋天的味道。',
    tags: ['休闲收集', '2D', '单人'],
    engine: 'HTML5 Canvas',
    version: '0.1',
    cover: '/images/demos/autumn.webp',
    play: '/demos/xiaohutao/index.html',
    download: '/demos/xiaohutao/index.html',
    controls: [
      ['← → / A D', '左右移动'],
      ['触摸 / 鼠标', '按住拖动'],
      ['空格', '暂停或继续'],
      ['R', '重新开始'],
    ],
    screenshots: [
      { src: '/images/demos/forest.webp', alt: '茶屋前的第一颗胡桃' },
      { src: '/images/demos/harvest.webp', alt: '秋日拾果 · 收集进度' },
    ],
    highlights: [
      ['游玩目标', '接住 12 颗胡桃就能带着一整篮果实回家。漏接不扣分，随时可以重新开始。'],
      [
        '手感调整',
        '按键和触屏共享坐标，收集判定落在篮口附近。用经过的秒数驱动移动，让高刷新率屏幕也能保持同样的速度。',
      ],
      ['离线卡带', '画面由 Canvas 实时绘制，场景和角色都在单个 HTML 文件中，下载后可以离线打开。'],
    ],
    review:
      '最早的小样把得分条件写成了果实中心落在篮口正中，擦边时看着像接到了，却没有加分。把果实半径计入判定，配上碎光和篮子回弹，接住的瞬间就清楚多了。',
  },
  {
    slug: 'rust-node',
    kind: 'rust',
    name: '胡桃节点',
    subtitle: '2C4G Rust 服务',
    summary: '为双核小服务器设计的轻量 API 节点。静态文件与服务分开部署，给请求处理留出更多空间。',
    cover: '/images/placeholders/node.svg',
    tags: ['Rust', 'Axum', 'Tokio'],
    screenshots: [
      { src: '/images/placeholders/architecture.svg', alt: '入口按路径转发至静态站与 Rust 节点' },
    ],
    highlights: [
      ['资源预算', '示例部署使用 2 vCPU 与 4 GB 内存。站点在本地构建，服务端只分发静态产物。'],
      ['访问路径', 'Caddy 或 Nginx 终结 HTTPS，/rust-api/ 转发到回环地址上的 Axum 应用。'],
      [
        '健康探测',
        '页面只在配置地址后发起一次请求。显示的是访客浏览器测得的往返耗时，超时则回到待机提示。',
      ],
    ],
    review:
      '早期设计把在线状态写死在模板里，静态页面很容易留下过时信息。改成按需探测后，配置容量、真实延迟和未知状态都能独立呈现。',
  },
  {
    slug: 'tea-ledger',
    kind: 'fullstack',
    name: '茶笺手账',
    subtitle: '前后端分离 Demo',
    summary: '把灵感、任务和素材归拢到一册轻量手账，练习前后端独立部署与接口设计。',
    tags: ['REST API', '前后端分离'],
    frontend: ['React', 'TypeScript'],
    backend: ['Axum', 'SQLite'],
    demoCredentials: { username: 'atelier_guest', password: 'walnut-demo' },
    cover: '/images/placeholders/ledger.svg',
    screenshots: [{ src: '/images/placeholders/ledger.svg', alt: '茶笺手账 · 双栏任务视图设计稿' }],
    highlights: [
      ['前端', '手账按日期分组，列表页只取标题、标签和预览文本，进入详情时再取完整正文。'],
      ['后端', '用独立数据集演示增删改查，保留原始样本以便重置。上方账号仅供界面演示。'],
      ['集成', '前端只持有相对路径，由反向代理选择后端。部署地址变化时无需重新编译接口域名。'],
    ],
    review:
      '把联调时最容易混淆的两件事分开记录，一是代理收到的路径，二是后端路由实际匹配的路径。用相同请求逐层验证后，大部分空列表问题都能迅速定位。',
  },
  {
    slug: 'pixel-box',
    kind: 'tool',
    name: '像素匣',
    subtitle: '图标调色板',
    summary: '给 16 像素道具图标准备的配色小样，在深浅底色上对照检查轮廓。',
    tags: ['Canvas', '像素画'],
    cover: '/images/placeholders/pixels.svg',
    screenshots: [{ src: '/images/placeholders/pixels.svg', alt: '胡桃、叶片、热茶与信封像素图标集' }],
    highlights: [
      ['整数缩放', '保留像素边缘，先检查原尺寸辨识度，再放大清理孤立色块。'],
      ['色阶', '以胡桃棕勾边、蜂蜜金提亮，重复使用图标间的中间色。'],
    ],
    review: '缩到背包栏的尺寸时，杯口只剩几个像素。去掉装饰线，换成两格蒸汽，比继续添加高光更好认。',
  },
  {
    slug: 'ink-porter',
    kind: 'tool',
    name: '墨迹搬运工',
    subtitle: 'Markdown 迁移工具',
    summary: '把导出的 CSDN 原稿收进工坊，本地化图片，补全文章元数据，保留原文链接。',
    tags: ['Node.js', 'Markdown'],
    cover: '/images/placeholders/porter.svg',
    screenshots: [{ src: '/images/placeholders/porter.svg', alt: 'Markdown 原稿与图片归档流程图' }],
    highlights: [
      ['保留原稿', '只读取导出目录，处理结果写入站点内容目录。'],
      ['避免覆盖', '默认跳过已有文章；图片按 URL 归档，同一篇内复用相同资源。'],
    ],
    review:
      '迁移中最容易漏掉的是正文里的 HTML 图片和代码围栏里的示例链接。单独处理这两类内容能减少导入后的人工校对。',
  },
]

export const flagship = projects.find((p) => p.kind === 'game')!
export const fullstack = projects.find((p) => p.kind === 'fullstack')!
export const rust = projects.find((p) => p.kind === 'rust')!
