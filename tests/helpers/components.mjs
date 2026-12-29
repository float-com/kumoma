import { existsSync, readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import ts from 'typescript'
import { reset, render } from './draft-hooks.mjs'
import { setImmediate } from 'node:timers/promises'

// 只在本测试进程中替换浏览器边界和 React 挂载。读取真实组件、事件处理器与 API。
const src = new URL('../../src/', import.meta.url).href
registerHooks({
  load(url, context, next) {
    if (!url.startsWith(src) || !url.endsWith('.tsx')) return next(url, context)
    const { outputText } = ts.transpileModule(readFileSync(new URL(url), 'utf8'), {
      compilerOptions: {
        jsx: ts.JsxEmit.ReactJSX,
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.ESNext,
      },
    })
    return { shortCircuit: true, format: 'module', source: outputText }
  },
  resolve(specifier, context, next) {
    if (context.parentURL?.startsWith(src)) {
      // 组件的样式副作用由生产构建和浏览器覆盖，Node 测试只执行交互逻辑。
      if (specifier.startsWith('../../styles/') && specifier.endsWith('.css'))
        return { url: 'data:text/javascript,export {}', shortCircuit: true }
      if (specifier === 'react')
        return { url: new URL('./draft-hooks.mjs', import.meta.url).href, shortCircuit: true }
      if (specifier.startsWith('.') && !/\.\w+$/.test(specifier))
        specifier += existsSync(new URL(specifier + '.ts', context.parentURL)) ? '.ts' : '.tsx'
    }
    return next(specifier, context)
  },
})

export function walk(node) {
  if (Array.isArray(node)) return node.flatMap(walk)
  if (!node?.props) return []
  return [node, ...walk(node.props.children)]
}
export function text(node) {
  if (Array.isArray(node)) return node.map(text).join('')
  if (node?.props) return text(node.props.children)
  return typeof node === 'string' || typeof node === 'number' ? String(node) : ''
}
export function mockGlobals(t, values) {
  for (const [key, value] of Object.entries(values)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true })
    t.after(() => (previous ? Object.defineProperty(globalThis, key, previous) : delete globalThis[key]))
  }
}
export function mount(component) {
  reset()
  const draw = () => render(component)
  draw()
  return {
    draw,
    async flush() {
      await setImmediate()
      draw()
      return draw()
    },
    find(fn) {
      return walk(draw()).find(fn)?.props
    },
    button(label) {
      return this.find((n) => n.type === 'button' && text(n) === label)
    },
  }
}
