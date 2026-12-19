import rss from '@astrojs/rss'
import { posts, postInfo } from '../lib/blog'
import { site } from '../config/site'

export async function GET() {
  return rss({
    ...site.rss,
    site: site.url,
    stylesheet: '/rss.xsl',
    customData: '<language>zh-CN</language>',
    items: (await posts()).map((post) => ({
      title: post.data.title,
      description: post.data.summary,
      pubDate: post.data.pubDate,
      link: postInfo(post).href,
      categories: [post.data.category, ...post.data.tags],
    })),
  })
}
