import type { Column, Volume } from '../../lib/columns'

export function columnData({ name, summary, theme, cover, order, pinned }: Column): Column {
  return { name, summary, theme, cover, order, pinned }
}

// 只固化移动影响到的前缀和已配置项，不能随手把私稿专栏名写进公开设置。
export function moveColumn(items: Column[], ranked: Volume[], index: number, by: -1 | 1) {
  const next = index + by
  if (!ranked[index] || !ranked[next] || ranked[index].pinned !== ranked[next].pinned) return items
  const books = [...ranked]
  books.splice(next, 0, ...books.splice(index, 1))
  const saved = new Set(items.map((book) => book.name))
  return books
    .filter((book, i) => i <= Math.max(next, index) || saved.has(book.name))
    .map((book, order) => ({ ...columnData(book), order }))
}
