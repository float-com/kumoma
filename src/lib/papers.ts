export const paperKey = 'kumoma-guestbook'
export const moods = ['晴朗', '松弛', '期待', '打气', '想喝茶'] as const
export type Paper = { id: string; name: string; mood: string; message: string; date: string }

export function parsePapers(raw: string | null): Paper[] {
  const value: unknown = JSON.parse(raw || '[]')
  if (!Array.isArray(value)) throw Error('invalid paper collection')
  return value.filter(
    (p): p is Paper =>
      !!p &&
      typeof p === 'object' &&
      typeof p.id === 'string' &&
      typeof p.name === 'string' &&
      p.name.trim().length > 0 &&
      p.name.length <= 16 &&
      typeof p.message === 'string' &&
      p.message.trim().length > 0 &&
      p.message.length <= 96 &&
      moods.some((m) => m === p.mood) &&
      typeof p.date === 'string' &&
      /^\d{4}-\d{2}-\d{2}$/.test(p.date),
  )
}
