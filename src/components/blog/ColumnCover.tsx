import { useState } from 'react'
import { Pin } from 'lucide-react'
import { description, type Column, type Volume } from '../../lib/columns'
import { validArticleUrl } from '../../lib/articles'
import { imageReferrerPolicy } from '../../lib/mediaPolicy'

function Ginkgo({ placement }: { placement: string }) {
  return (
    <g transform={placement}>
      <path d="M0 36 Q-8 17 0 0" stroke="var(--ivory)" fill="none" strokeWidth="1.4" />
      <path
        d="M0 0 Q-7 -11 -27 -14 Q-30 -21 -24 -22 Q-24 -28 -17 -28 Q-14 -35 -6 -33 Q-4 -31 -3 -24 L0 -34 Q9 -38 14 -32 Q23 -32 23 -26 Q30 -24 27 -17 Q11 -16 0 0Z"
        fill="var(--leaf)"
      />
      <path
        d="M0 0 Q-5 -13 -23 -21 M0 0 Q-5 -19 -16 -28 M0 0 L-6 -30 M0 0 L7 -32 M0 0 Q6 -20 16 -30 M0 0 Q8 -16 23 -23"
        fill="none"
        stroke="var(--deep)"
        strokeWidth=".7"
        opacity=".34"
      />
    </g>
  )
}

export function ColumnCover({ book }: { book: Column }) {
  const [failed, setFailed] = useState('')
  const image = book.cover && failed !== book.cover && validArticleUrl(book.cover)
  const leaf = book.theme === 'sage' || book.theme === 'amber'
  return (
    <span className="column-cover" data-ink={book.theme} aria-hidden="true">
      {image ? (
        <img
          src={book.cover}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy={imageReferrerPolicy(book.cover)}
          onError={() => setFailed(book.cover)}
        />
      ) : (
        <svg viewBox="0 0 100 126" preserveAspectRatio="xMidYMid slice" fill="none">
          <g stroke="currentColor" strokeWidth=".65" opacity=".58">
            <path d="M12 0v126 M88 0v126 M0 17h100 M0 103h100 M0 79h100" strokeDasharray="2 3" />
            <circle cx="54" cy="52" r="34" />
            <circle cx="54" cy="52" r="38" strokeDasharray="26 7 2 5" />
            <path d="M9 17h6m-3 -3v6 M85 103h6m-3 -3v6" strokeWidth="1.4" />
          </g>
          <circle cx={leaf ? 54 : 62} cy={leaf ? 52 : 46} r={leaf ? 26 : 18} fill="var(--sun)" />
          <path
            d="M-6 77 8 70 14 72 30 65 43 67 60 54 67 58 83 46 110 63V130H-6Z"
            fill="currentColor"
            opacity=".44"
          />
          <path d="M-4 59 15 51 39 74 53 78 77 93 106 89V130H-4Z" fill="currentColor" opacity=".66" />
          <path d="M-3 99 Q23 92 44 77 T107 62V130H-3Z" fill="currentColor" />
          <g stroke="var(--ivory)" strokeLinecap="round">
            <path
              d="M-2 110 Q26 89 39 93 T105 71 M-2 116 Q26 95 40 99 T105 77 M-2 122 Q26 101 41 105 T105 83"
              opacity=".42"
            />
            <path d="M58 34h34m-14 4h24M0 77h28m-12 4h22" opacity=".76" />
          </g>
          {leaf ? (
            <>
              <Ginkgo placement="translate(43 58) rotate(-22) scale(.91)" />
              <Ginkgo placement="translate(66 82) rotate(37) scale(.52)" />
            </>
          ) : (
            <path
              d="M13 39q7 -1 11 5q3 -6 10 -6 M32 30q5 0 8 4q2 -5 7 -5"
              stroke="currentColor"
              strokeWidth="1.8"
            />
          )}
          <path d="M84 17v12m-6 -6h12 M13 97h6m-3 -3v6" stroke="var(--ivory)" strokeWidth="1.25" />
        </svg>
      )}
    </span>
  )
}

export function VolumeLabel({ book, number }: { book: Volume; number: number }) {
  return (
    <>
      <span className="volume-copy">
        <span className="volume-meta">
          <span aria-hidden="true">VOL. {String(number).padStart(2, '0')}</span>
          {book.pinned && <Pin size={13} aria-label="已置顶" />}
          <span className="volume-count">{book.count} 篇</span>
        </span>
        <strong>{book.name}</strong>
        <span className="volume-guide">{description(book)}</span>
        <span className="volume-date">{book.latest ? '更新 ' + book.latest : '准备中'}</span>
      </span>
      <ColumnCover book={book} />
    </>
  )
}
