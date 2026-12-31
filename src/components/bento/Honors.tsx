import { useState } from 'react'
import { Trophy, Medal, Gamepad2, FileBadge, ArrowUpRight } from 'lucide-react'
import { resume } from '../../config/resume'
import { isDemo, isPersonal } from '../../config/mode'
import { certificateImage, type ResumeData, type Snapshot } from '../../lib/showcase'
import { imageReferrerPolicy } from '../../lib/mediaPolicy'
import { useRemote } from '../../lib/remote'
import Dialog from '../layout/Dialog'
import RemoteNotice from '../layout/RemoteNotice'
import '../../styles/honors.css'

const emblems = { trophy: Trophy, medal: Medal, game: Gamepad2 }

export function Honors({
  awards,
  compact,
  sample,
}: {
  awards: ResumeData['awards']
  compact?: boolean
  sample: boolean
}) {
  const [photo, show] = useState<{ src: string; title: string }>()
  return (
    <>
      <ul
        className={'honor-badges' + (compact ? ' compact' : '')}
        aria-label={sample ? '竞赛与荣誉示例' : '竞赛与荣誉'}
      >
        {awards.map((award, i) => {
          const Icon = emblems[award.emblem ?? 'medal']
          const src = certificateImage(award)
          return (
            <li key={i} className="foil cut" data-tone={award.tone}>
              <span className="emblem" aria-hidden="true">
                <Icon size={22} strokeWidth={1.8} />
              </span>
              <div>
                <small>{award.year}</small>
                <strong>{award.result}</strong>
                <span>{award.title}</span>
              </div>
              {src && (
                <button
                  type="button"
                  className="certificate"
                  aria-label={'查看证书 ' + award.title}
                  title="查看证书"
                  onClick={() => show({ src, title: award.title })}
                >
                  <FileBadge size={18} />
                </button>
              )}
            </li>
          )
        })}
      </ul>
      {photo && (
        <Dialog title={photo.title + ' · 证书'} close={() => show(undefined)} variant="lightbox">
          <img
            className="light-image"
            referrerPolicy={imageReferrerPolicy(photo.src)}
            src={photo.src}
            alt={photo.title + ' 证书'}
          />
        </Dialog>
      )}
    </>
  )
}

export function AboutHonors() {
  const remote = useRemote<Snapshot<ResumeData>>('/api/resume')
  const { data } = remote
  const sample = isDemo && !data?.configured && resume.sample
  const awards = data?.configured ? data.awards : isDemo ? resume.awards : []
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 mt-3 mb-5">
        <h2>竞赛与荣誉{sample && <small>示例资料</small>}</h2>
        <a className="more" href="/resume/#honors">
          查看完整简历
          <ArrowUpRight size={16} />
        </a>
      </div>
      {isPersonal && !awards.length ? (
        <RemoteNotice remote={remote} label="竞赛与荣誉">尚未公布竞赛与荣誉记录。</RemoteNotice>
      ) : (
        <Honors compact awards={awards} sample={sample} />
      )}
    </>
  )
}
