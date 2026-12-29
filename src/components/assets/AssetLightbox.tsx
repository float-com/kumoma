import { Download } from 'lucide-react'
import { imageReferrerPolicy } from '../../lib/mediaPolicy'
import type { AssetItem } from '../../lib/showcase'
import Dialog from '../layout/Dialog'

export default function AssetLightbox({ asset, close }: { asset: AssetItem; close: () => void }) {
  return (
    <Dialog title={asset.name} close={close} variant="lightbox">
      <img
        className="light-image"
        referrerPolicy={imageReferrerPolicy(asset.image)}
        src={asset.image}
        alt={asset.name}
      />
      {asset.file && (asset.category === '音频' || /\.(?:mp3|wav|m4a|ogg)(?:[?#]|$)/i.test(asset.file)) && (
        <audio controls preload="metadata" src={asset.file} />
      )}
      <div className="light-foot">
        <span>
          {asset.format} · {asset.size}
        </span>
        <span>{asset.license}</span>
        {asset.license === '免费下载' && (
          <a
            href={asset.file || asset.image}
            className="btn primary cut"
            referrerPolicy={imageReferrerPolicy(asset.file || asset.image)}
            download
          >
            <Download size={16} />
            下载
          </a>
        )}
      </div>
    </Dialog>
  )
}
