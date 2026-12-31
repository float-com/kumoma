import { navigation, site } from '../config/site.ts'

export type SearchItem = { title: string; type: string; keywords: string; href: string }

const pageKeywords: Record<string, string> = {
  '/': [site.name, site.brand, site.subtitle, '/'].join(' '),
  '/notes/': '碎碎念 微动态 时间轴',
  '/assets/': '素材库 画廊 像素 插画',
  '/about/': '关于我 友链 留言 纸笺 留言板',
  '/resume/': '简历 resume PDF 求职 履历',
}
export const navigationEntries: SearchItem[] = [
  ...navigation.map(([title, href]) => ({
    title: href === '/resume/' ? '在线简历' : title,
    type: '页面',
    href,
    keywords: pageKeywords[href] ?? href,
  })),
  { title: '碎碎念动态', type: '页面', href: '/notes/', keywords: pageKeywords['/notes/'] },
  { title: '素材画廊', type: '页面', href: '/assets/', keywords: pageKeywords['/assets/'] },
  { title: '暖茶留言笺', type: '页面', href: '/about/#guestbook', keywords: '纸笺 留言墙 留言板 guestbook' },
  {
    title: '云隙写作台',
    type: '后台',
    href: '/studio/',
    keywords: '写作台 后台 编辑 Markdown studio 发文章 图床 管理',
  },
]

let pending: Promise<SearchItem[]> | undefined

// 首次打开才读取，共享在途请求。离线时保留导航，失败不写入缓存。
export function loadSearchIndex(): Promise<SearchItem[]> {
  pending ??= fetch('/search-index.json', { signal: AbortSignal.timeout(8000) })
    .then(async (response) => {
      if (!response.ok) throw new Error('索引暂不可用')
      const entries: SearchItem[] = await response.json()
      if (
        !Array.isArray(entries) ||
        !entries.length ||
        !entries.every(
          (entry) =>
            typeof entry?.title === 'string' &&
            typeof entry.keywords === 'string' &&
            typeof entry.type === 'string' &&
            typeof entry.href === 'string' &&
            /^\/(?![\\/])/.test(entry.href),
        )
      )
        throw new Error('索引内容不完整')
      return entries
    })
    .catch((error) => {
      pending = undefined
      throw error
    })
  return pending
}
