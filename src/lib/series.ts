interface Article {
  id: string
  data: { series?: string; seriesOrder?: number; pubDate: Date; relatedProjects?: string[] }
}

// 编号优先，未编号的篇目按发表时间补在末尾，不改变全站的倒序列表。
export function seriesFor<T extends Article>(articles: T[], series?: string) {
  if (!series) return []
  return articles
    .filter((p) => p.data.series === series)
    .sort(
      (a, b) =>
        (a.data.seriesOrder ?? Infinity) - (b.data.seriesOrder ?? Infinity) ||
        a.data.pubDate.getTime() - b.data.pubDate.getTime() ||
        a.id.localeCompare(b.id),
    )
}

export function forProject<T extends Article>(articles: T[], slug: string) {
  return articles.filter((p) => p.data.relatedProjects?.includes(slug))
}
