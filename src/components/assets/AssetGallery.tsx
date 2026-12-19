import { useEffect, useState } from 'react'
import { ZoomIn } from 'lucide-react'
import { assets, categories, type Asset } from '../../config/assets'
import AssetLightbox from './AssetLightbox'

export default function AssetGallery() {
  const [filter, setFilter] = useState('全部')
  const [selected, select] = useState<Asset>()
  useEffect(() => {
    function sync() {
      select(assets.find((a) => a.id === location.hash.slice(1)))
    }
    sync()
    addEventListener('hashchange', sync)
    return () => removeEventListener('hashchange', sync)
  }, [])
  return (
    <>
      <div className="filters" role="group" aria-label="素材分类">
        {['全部', ...categories].map((c) => (
          <button key={c} className="cut" aria-pressed={filter === c} onClick={() => setFilter(c)}>
            {c}
          </button>
        ))}
      </div>
      <div className="gallery">
        {assets
          .filter((a) => filter === '全部' || filter === a.category)
          .map((a) => (
            <button className="panel asset-tile" data-tilt="" key={a.id} onClick={() => select(a)}>
              <span className="cover">
                <img src={a.image} alt={a.name} />
              </span>
              <span className="section-head">
                <strong>{a.name}</strong>
                <ZoomIn size={18} />
              </span>
              <span className="section-head">
                <small>
                  {a.category} · {a.format}
                </small>
                <span className="chip foil">{a.license}</span>
              </span>
            </button>
          ))}
      </div>
      {selected && (
        <AssetLightbox
          asset={selected}
          close={() => {
            select(undefined)
            if (location.hash) history.replaceState(history.state, '', location.pathname + location.search)
          }}
        />
      )}
    </>
  )
}
