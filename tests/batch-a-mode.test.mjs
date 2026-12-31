import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'

// 在独立进程中实际加载配置，避免前一个模式的模块缓存影响结果。
function boot(mode, checks = '') {
  const env = { ...process.env }
  if (mode === undefined) delete env.PUBLIC_KUMOMA_MODE
  else env.PUBLIC_KUMOMA_MODE = mode
  return spawnSync(process.execPath, ['--input-type=module', '-e', `
    import assert from 'node:assert/strict'
    import { kumomaMode, isDemo, isPersonal } from './src/config/mode.ts'
    import { mergeWorks, mergeAssets, homeWorks, resumeTools, defaultResume } from './src/lib/showcase.ts'
    ${checks}
  `], { env, encoding: 'utf8' })
}

test('F01 默认模式保留演示内容与 PDF', () => {
  const result = boot(undefined, `
    assert.deepEqual([kumomaMode, isDemo, isPersonal], ['demo', true, false])
    assert.equal(homeWorks().main.slug, 'xiaohutao')
    assert.equal(mergeAssets(undefined, [{id:'demo'}]).length, 1)
    assert.equal(resumeTools().download, '/files/resume.pdf')
    assert.ok(defaultResume().education.length)
  `)
  assert.equal(result.status, 0, result.stderr)
})

test('F01 personal 不补示例，在线同名作品没有继承示例试玩和账号', () => {
  const result = boot('personal', `
    assert.deepEqual([kumomaMode, isDemo, isPersonal], ['personal', false, true])
    assert.deepEqual(mergeWorks(), [])
    assert.deepEqual(homeWorks(), { main:undefined, secondary:undefined })
    const one = { slug:'xiaohutao', name:'个人作品' }
    assert.deepEqual(homeWorks({items:[one]}), {
      main:{ ...one, href:'/works/view/?slug=xiaohutao' }, secondary:undefined,
    })
    const two = { slug:'tea-ledger', name:'账本' }
    assert.equal(homeWorks({items:[two, one]}).main.slug, two.slug)
    assert.equal(homeWorks({items:[two, one], featured_slug:one.slug}).secondary.slug, two.slug)
    assert.deepEqual(mergeAssets(undefined, [{id:'demo'}]), [])
    assert.deepEqual(mergeAssets({items:[{id:'own'}]}, [{id:'demo'}]), [{id:'own'}])
    assert.equal(resumeTools(undefined, '/files/resume.pdf').download, '')
    assert.equal(resumeTools('/uploads/own.pdf').download, '/uploads/own.pdf')
    assert.equal(defaultResume().name, '')
    assert.deepEqual(defaultResume().education, [])
  `)
  assert.equal(result.status, 0, result.stderr)
})

test('F01 同域切换不展示旧静态书签，也不删除原记录或影响在线书签', () => {
  const result = boot('personal', `
    import { readBookmark } from './src/lib/bookmark.ts'
    const old = { slug:'rust-2c4g', title:'旧文', savedAt:123, href:'/blog/rust-2c4g/' }
    let saved = JSON.stringify(old)
    globalThis.localStorage = { getItem:()=>saved }
    assert.equal(readBookmark(), null)
    assert.deepEqual(JSON.parse(saved), old)
    saved = JSON.stringify({ ...old, href:'/blog/read/?slug=rust-2c4g' })
    assert.deepEqual(readBookmark(), JSON.parse(saved))
  `)
  assert.equal(result.status, 0, result.stderr)
})

test('F01 非法模式在配置加载阶段失败', () => {
  for (const value of ['', 'Personal', 'dev']) {
    const result = boot(value)
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /PUBLIC_KUMOMA_MODE 仅支持 demo 或 personal/)
  }
})
