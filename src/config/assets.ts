import { site, character } from './site'
import { isPersonal } from './mode.ts'

export const categories = ['立绘插画', 'UI 组件', '贴图像素', '音频'] as const
export interface Asset {
  id: string
  name: string
  category: (typeof categories)[number]
  image: string
  format: string
  size: string
  license: '仅展示' | '免费下载'
  file?: string
}

export const assets: Asset[] = isPersonal ? [] : [
  {
    id: 'kumo',
    name: site.speaker,
    category: '立绘插画',
    image: character,
    format: site.character ? 'WebP' : 'SVG',
    size: site.character ? '1024 × 1280' : '400 × 500',
    license: '仅展示',
  },
  {
    id: 'hud',
    name: '云隙对话界面',
    category: 'UI 组件',
    image: '/images/placeholders/hud.svg',
    format: 'SVG',
    size: '800 × 500',
    license: '免费下载',
  },
  {
    id: 'pixels',
    name: '秋日背包图标',
    category: '贴图像素',
    image: '/images/placeholders/pixels.svg',
    format: 'SVG',
    size: '800 × 500',
    license: '免费下载',
  },
  {
    id: 'music',
    name: site.now.bgm,
    category: '音频',
    image: '/images/placeholders/music.svg',
    format: site.now.audio.split(/[?#]/)[0].split('.').at(-1)?.toUpperCase() || '音频',
    size: '32 秒 · 循环',
    license: '免费下载',
    file: site.now.audio,
  },
]
