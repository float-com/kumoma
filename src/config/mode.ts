export type KumomaMode = 'demo' | 'personal'

export function parseKumomaMode(value: string = 'demo'): KumomaMode {
  if (value !== 'demo' && value !== 'personal') {
    throw new Error('PUBLIC_KUMOMA_MODE 仅支持 demo 或 personal')
  }
  return value
}

// Vite 构建时内联公开配置。裸 Node（巡检、单测）没有 import.meta.env。
const requested = import.meta.env?.PUBLIC_KUMOMA_MODE ??
  (typeof process !== 'undefined' ? process.env.PUBLIC_KUMOMA_MODE : undefined) ?? 'demo'
// 直接使用构建常量判断，打包器可以消除另一模式的数据和分支。
export const kumomaMode = parseKumomaMode(requested)
export const isDemo = requested === 'demo'
export const isPersonal = requested === 'personal'
