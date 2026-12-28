import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { registerHooks } from 'node:module'
import { createElement } from 'react'
import { renderToReadableStream } from 'react-dom/server'
import ts from 'typescript'

// 只替换构建器入口，直接执行项目交给 Astro 的 generateId 和 React 的懒加载组件。
const source = new URL('../src/', import.meta.url).href
const astro = new URL('./astro-entry.mjs', import.meta.url).href
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.startsWith(source)) {
      if (specifier === 'astro:content' || specifier === 'astro/loaders')
        return { shortCircuit: true, url: astro }
      if (specifier.startsWith('.') && !/\.\w+$/.test(specifier)) specifier += '.ts'
    }
    return next(specifier, context)
  },
  load(url, context, next) {
    if (url === astro)
      return {
        shortCircuit: true,
        format: 'module',
        source: 'export {z} from "astro/zod"; export const glob = v => v, defineCollection = v => v',
      }
    if (url !== source + 'components/studio/lazyStudio.tsx') return next(url, context)
    const { outputText } = ts.transpileModule(readFileSync(new URL(url), 'utf8'), {
      compilerOptions: {
        jsx: ts.JsxEmit.ReactJSX,
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.ESNext,
      },
    })
    return { shortCircuit: true, format: 'module', source: outputText }
  },
})
const { collections } = await import('../src/content.config.ts')
const { lazyStudio } = await import('../src/components/studio/lazyStudio.tsx')
hooks.deregister()

test('文章热重载改名后可复用旧标识，两个现存文件仍不能声明同一个标识', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'kumoma-slugs-'))
  const base = pathToFileURL(root + sep)
  t.after(() => {
    unlinkSync(new URL('a.md', base))
    unlinkSync(new URL('b.md', base))
    rmdirSync(root)
  })
  writeFileSync(new URL('a.md', base), '')
  writeFileSync(new URL('b.md', base), '')
  const id = (entry, slug) => collections.blog.loader.generateId({ entry, data: { slug }, base })
  assert.equal(id('a.md', 'first'), 'first')
  assert.equal(id('a.md', 'second'), 'second')
  assert.equal(id('b.md', 'first'), 'first')
  assert.throws(() => id('b.md', 'second'), /重复/)
  assert.equal(id('removed.md', 'moved'), 'moved')
  assert.equal(id('renamed.md', 'moved'), 'moved')
})

test('旧编辑器实例加载失败不污染重挂后的新画布', async () => {
  let online = false
  const Editor = lazyStudio('MarkdownEditor', async () => {
    if (!online) throw Error('分块暂时不可用')
    return { default: () => createElement('p', {}, '重挂成功') }
  })
  async function open() {
    let failure
    const stream = await renderToReadableStream(createElement(Editor), {
      onError(error) {
        failure = error
      },
    })
    await stream.allReady
    if (failure) throw failure
    return new Response(stream).text()
  }
  await assert.rejects(open(), /分块暂时不可用/)
  online = true
  assert.match(await open(), /<p>重挂成功<\/p>/)
})
