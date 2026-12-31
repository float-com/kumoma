import { useEffect, useState, useMemo } from 'react'
import { ZoomIn } from 'lucide-react'
import { assets as defaults } from '../../config/assets'
import { isPersonal } from '../../config/mode'
import RemoteNotice from '../layout/RemoteNotice'
import { mergeAssets, type AssetsData } from '../../lib/showcase'
import { useRemote } from '../../lib/remote'
import { imageReferrerPolicy } from '../../lib/mediaPolicy'
import AssetLightbox from './AssetLightbox'

export default function AssetGallery() {
  const remote = useRemote<AssetsData>('/api/assets')
  const { data } = remote
  const assets = useMemo(() => mergeAssets(data, defaults), [data])
  const categories = [...new Set(assets.map((a) => a.category))]
  const [choice, setFilter] = useState('')
  const filter = categories.includes(choice) ? choice : ''
  const [id, select] = useState<string>()
  const selected = assets.find((a) => a.id === id)
  useEffect(() => {
    function sync() {
      try {
        select(decodeURIComponent(location.hash.slice(1)))
      } catch {
        select(undefined)
      }
    }
    sync()
    addEventListener('hashchange', sync)
    return () => removeEventListener('hashchange', sync)
  }, [])
  if (isPersonal && !assets.length)
    return <RemoteNotice remote={remote} label="素材库">素材正在整理中，欢迎稍后再来。</RemoteNotice>
  return (
    <>
      <div className="filters" role="group" aria-label="素材分类">
        {['', ...categories].map((c) => (
          <button key={c} className="cut" aria-pressed={filter === c} onClick={() => setFilter(c)}>
            {c || '全部'}
          </button>
        ))}
      </div>
      <div className="gallery">
        {assets
          .filter((a) => !filter || filter === a.category)
          .map((a) => (
            <button className="panel asset-tile" data-tilt="" key={a.id} onClick={() => select(a.id)}>
              <span className="cover">
                <img
                  loading="lazy"
                  referrerPolicy={imageReferrerPolicy(a.image)}
                  src={a.image}
                  alt={a.name}
                />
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
      {!assets.length && <p>素材正在整理中。</p>}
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
