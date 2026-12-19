import { Download } from 'lucide-react'
import type { Asset } from '../../config/assets'
import Dialog from '../layout/Dialog'

export default function AssetLightbox({ asset, close }: { asset: Asset; close: () => void }) {
  return (
    <Dialog title={asset.name} close={close} variant="lightbox">
      <img className="light-image" src={asset.image} alt={asset.name} />
      {asset.category === '音频' && <audio controls preload="metadata" src={asset.file} />}
      <div className="light-foot">
        <span>
          {asset.format} · {asset.size}
        </span>
        <span>{asset.license}</span>
        {asset.license === '免费下载' && (
          <a href={asset.file || asset.image} className="btn primary cut" download>
            <Download size={16} />
            下载
          </a>
        )}
      </div>
    </Dialog>
  )
}
