import { useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { demoProps, kinds, projectTitle, type Kind, type Project } from '../../config/projects'
import CredentialsCopy from './CredentialsCopy'
import PlayableConsoleModal from './PlayableConsoleModal'

export default function WorkFilterGrid({ projects }: { projects: Project[] }) {
  const [filter, setFilter] = useState<Kind | 'all'>('all')
  const list = projects.filter((p) => filter === 'all' || p.kind === filter)
  return (
    <>
      <div className="filters" role="group" aria-label="按作品类型筛选">
        {Object.entries({ all: '全部', ...kinds }).map(([id, title]) => (
          <button
            className="cut"
            key={id}
            aria-pressed={filter === id}
            onClick={() => setFilter(id as typeof filter)}
          >
            {title}
          </button>
        ))}
      </div>
      <div className="gallery">
        {list.map((p) => (
          <article
            className={`panel work-tile work-${p.kind}`}
            key={p.slug}
            data-tilt={p.kind === 'game' ? '' : undefined}
          >
            {p.kind === 'game' && <i className="game-grip" aria-hidden="true" />}
            <a className="cover" href={`/works/${p.slug}/`}>
              <img src={p.cover} alt={projectTitle(p)} />
            </a>
            <div className="tile-body">
              <span className="mono">
                {kinds[p.kind]}　//　{p.kind === 'game' ? p.engine || p.tags[0] : p.subtitle}
              </span>
              <h2>
                <a href={`/works/${p.slug}/`}>
                  {projectTitle(p)}
                  <ArrowUpRight size={22} />
                </a>
              </h2>
              <p>{p.summary}</p>
              <div className="stack-tags">
                {(p.frontend || p.tags).map((t) => (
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
              {p.demoCredentials && <CredentialsCopy credentials={p.demoCredentials} />}
              {p.play && <PlayableConsoleModal game={demoProps(p)} />}
            </div>
          </article>
        ))}
      </div>
    </>
  )
}
