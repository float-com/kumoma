import { useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { demoProps } from '../../config/projects'
import { isPersonal } from '../../config/mode'
import RemoteNotice from '../layout/RemoteNotice'
import { mergeWorks, workCategory, workTitle, type WorksData } from '../../lib/showcase'
import { useRemote } from '../../lib/remote'
import { imageReferrerPolicy } from '../../lib/mediaPolicy'
import CredentialsCopy from './CredentialsCopy'
import PlayableConsoleModal from './PlayableConsoleModal'

export default function WorkFilterGrid() {
  const remote = useRemote<WorksData>('/api/works')
  const projects = mergeWorks(remote.data)
  const categories = [...new Set(projects.map(workCategory))]
  const [choice, setFilter] = useState('')
  if (isPersonal && !projects.length)
    return <RemoteNotice remote={remote} label="作品集">作品正在整理中，欢迎稍后再来。</RemoteNotice>
  const filter = categories.includes(choice) ? choice : ''
  const list = projects.filter((p) => !filter || workCategory(p) === filter)
  return (
    <>
      <div className="filters" role="group" aria-label="按作品类型筛选">
        {['', ...categories].map((id) => (
          <button className="cut" key={id} aria-pressed={filter === id} onClick={() => setFilter(id)}>
            {id || '全部'}
          </button>
        ))}
      </div>
      {!projects.length && <p>作品正在整理中。</p>}
      <div className="gallery">
        {list.map((p) => (
          <article
            className={`panel work-tile work-${p.kind}`}
            key={p.slug}
            data-tilt={p.kind === 'game' ? '' : undefined}
          >
            {p.kind === 'game' && <i className="game-grip" aria-hidden="true" />}
            <a className="cover" href={p.href}>
              <img referrerPolicy={imageReferrerPolicy(p.cover)} src={p.cover} alt={workTitle(p)} />
            </a>
            <div className="tile-body">
              <span className="mono">
                {workCategory(p)}　//　
                {p.kind === 'game' ? p.engine || p.tags[0] : p.subtitle}
              </span>
              <h2>
                <a href={p.href}>
                  {workTitle(p)}
                  <ArrowUpRight size={22} />
                </a>
              </h2>
              <p>{p.summary}</p>
              <div className="stack-tags">
                {(p.frontend.length ? p.frontend : p.tags).map((t) => (
                  <span key={t} className="chip foil">
                    {t}
                  </span>
                ))}
                {p.backend?.map((t) => (
                  <span key={t} className="chip sage foil">
                    {t}
                  </span>
                ))}
              </div>
              {p.demo_credentials && <CredentialsCopy credentials={p.demo_credentials} />}
              {p.playable && <PlayableConsoleModal game={demoProps(p.playable)} />}
            </div>
          </article>
        ))}
      </div>
    </>
  )
}
