import type { Theme } from '../lib/columns'

export interface ColumnCoverPreset {
  id: string
  label: string
  scene: string
  src: string
  theme: Theme
  keywords: readonly string[]
}

// 只登记站内路径。图片由实际选中的书封或写作台图库按需加载。
export const columnCovers: readonly ColumnCoverPreset[] = [
  {
    id: 'algorithm', label: '算法与竞赛', scene: '黑板前的最后一道题',
    src: '/images/columns/kumo/algorithm.webp', theme: 'walnut',
    keywords: ['算法', '数据结构', '竞赛', '刷题', '动态规划', '图论', '洛谷', '力扣', '蓝桥杯', 'Algorithm', 'Algorithms', 'Data Structures', 'C++', 'LeetCode', 'ACM', 'Codeforces'],
  },
  {
    id: 'architecture', label: '系统架构', scene: '桌上的微缩城市',
    src: '/images/columns/kumo/architecture.webp', theme: 'tea',
    keywords: ['架构', '系统设计', '分布式', '微服务', '设计模式', '后端', 'Architecture', 'System Design', 'Backend', 'Microservices'],
  },
  {
    id: 'artificial-intelligence', label: '人工智能', scene: '掌心里的微光',
    src: '/images/columns/kumo/artificial-intelligence.webp', theme: 'amber',
    keywords: ['人工智能', '大模型', '智能体', '机器学习', '深度学习', '神经网络', '生成式', 'AI', 'AIGC', 'RAG', 'GraphRAG', 'LLM', 'Agent', 'Agents', 'ChatGPT', 'LangChain', 'PyTorch', 'Artificial Intelligence', 'Machine Learning'],
  },
  {
    id: 'daily-life', label: '日常随笔', scene: '银杏树下的手账',
    src: '/images/columns/kumo/daily-life.webp', theme: 'amber',
    keywords: ['日常', '生活', '随笔', '随想', '杂记', '碎碎念', '手账', '日记', 'Daily', 'Life', 'Diary', 'Journal'],
  },
  {
    id: 'database', label: '数据库', scene: '木柜里的索引卡',
    src: '/images/columns/kumo/database.webp', theme: 'walnut',
    keywords: ['数据库', '数据存储', '缓存', 'Database', 'SQL', 'MySQL', 'SQLite', 'SQLite3', 'Redis', 'PostgreSQL', 'MongoDB', 'NoSQL'],
  },
  {
    id: 'engineering', label: '工程制图', scene: '灯下的图纸与三角尺',
    src: '/images/columns/kumo/engineering.webp', theme: 'sage',
    keywords: ['给排水', '给水', '排水', '工程图', '工程制图', '施工图', '绘图', '水力学', 'CAD', 'AutoCAD', 'DWG', 'BIM', 'Engineering'],
  },
  {
    id: 'frontend', label: '前端开发', scene: '调色板上的界面草稿',
    src: '/images/columns/kumo/frontend.webp', theme: 'amber',
    keywords: ['前端', '网页', '界面设计', 'Frontend', 'Front-end', 'HTML', 'CSS', 'JavaScript', 'TypeScript', 'JS', 'TS', 'Vue', 'React', 'Astro', 'Tailwind', 'UI'],
  },
  {
    id: 'game-development', label: '游戏开发', scene: '松鼠陪玩的夜晚',
    src: '/images/columns/kumo/game-development.webp', theme: 'sage',
    keywords: ['游戏', '独游', '像素画', 'Game', 'Games', 'GameDev', 'Unity', 'Godot', 'Unreal', 'Pygame'],
  },
  {
    id: 'java', label: 'Java', scene: '咖啡旁的绿皮书',
    src: '/images/columns/kumo/java.webp', theme: 'sage',
    keywords: ['Java', 'JavaEE', 'JavaSE', 'JavaWeb', 'Spring', 'SpringBoot', 'Spring Cloud', 'JVM', 'JDK', 'Maven', 'MyBatis'],
  },
  {
    id: 'linux', label: 'Linux 与运维', scene: '深夜机房的值守',
    src: '/images/columns/kumo/linux.webp', theme: 'indigo',
    keywords: ['运维', '服务器', '容器', '部署', '操作系统', 'Linux', 'Ubuntu', 'CentOS', 'Debian', 'Shell', 'Docker', 'Kubernetes', 'K8s', 'Nginx', 'DevOps'],
  },
  {
    id: 'network', label: '计算机网络', scene: '连成星座的信号',
    src: '/images/columns/kumo/network.webp', theme: 'indigo',
    keywords: ['计算机网络', '网络', '通信', '协议', 'Network', 'Networking', 'TCP', 'UDP', 'HTTP', 'HTTPS', 'DNS', 'Socket', 'WebSocket'],
  },
  {
    id: 'python', label: 'Python', scene: '耳机里的编程时光',
    src: '/images/columns/kumo/python.webp', theme: 'tea',
    keywords: ['Python', 'FastAPI', 'Django', 'Flask', 'Pandas', 'NumPy', '爬虫', '数据分析'],
  },
  {
    id: 'reading', label: '阅读笔记', scene: '窗边翻到新的一页',
    src: '/images/columns/kumo/reading.webp', theme: 'sage',
    keywords: ['读书', '书评', '阅读', '书单', '文献', '论文', 'Reading', 'Books', 'Book', 'Paper'],
  },
  {
    id: 'security', label: '信息安全', scene: '盖上火漆的信',
    src: '/images/columns/kumo/security.webp', theme: 'indigo',
    keywords: ['网络安全', '信息安全', '安全', '隐私', '鉴权', '密码学', 'Security', 'Cybersecurity', 'Privacy', 'OAuth'],
  },
  {
    id: 'tooling', label: '开发工具', scene: '木桌上的小工具箱',
    src: '/images/columns/kumo/tooling.webp', theme: 'tea',
    keywords: ['工具', '效率', '版本控制', '自动化', 'Tool', 'Tools', 'Tooling', 'Git', 'GitHub', 'VSCode', 'IDE', 'Vim', 'Blender'],
  },
]
