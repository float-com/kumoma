import test from 'node:test'
import assert from 'node:assert/strict'
import { mockGlobals } from './helpers/components.mjs'
import { saveResume, resumeName } from '../src/lib/saveResume.ts'

const path = '/files/resume.pdf'
const name = '云隙-简历.pdf'
const bytes = '%PDF-1.6\n%%EOF\n'
test('E5 · 保存窗口在用户点击栈内打开，写入 PDF 后关闭，只在完成写入后报告保存', async (t) => {
  assert.equal(resumeName('云/隙?'), name)
  const steps = []
  mockGlobals(t, {
    window: {
      async showSaveFilePicker(options) {
        steps.push('picker')
        assert.equal(options.suggestedName, name)
        assert.deepEqual(options.types, [
          { description: 'PDF 文档', accept: { 'application/pdf': ['.pdf'] } },
        ])
        return {
          async createWritable() {
            return {
              async write(blob) {
                assert.equal(blob.type, 'application/pdf')
                assert.equal(await blob.text(), bytes)
                steps.push('write')
              },
              async close() {
                steps.push('close')
              },
            }
          },
        }
      },
    },
    fetch: async (url) => {
      assert.equal(url, path)
      steps.push('fetch')
      return new Response(bytes)
    },
  })
  const job = saveResume(path, name)
  assert.deepEqual(steps, ['picker'])
  assert.equal(await job, 'saved')
  assert.deepEqual(steps, ['picker', 'fetch', 'write', 'close'])
})

test('E5 · 用户取消保持静默，既不发起请求也不触发下载', async (t) => {
  let count = 0
  mockGlobals(t, {
    window: {
      async showSaveFilePicker() {
        throw new DOMException('cancel', 'AbortError')
      },
    },
    fetch: async () => {
      count++
    },
  })
  assert.equal(await saveResume(path, name), 'cancelled')
  assert.equal(count, 0)
})

for (const denied of [false, true])
  test(
    'E5 · ' + (denied ? '策略拒绝' : '不支持') + '选择器时采用 Blob 下载，释放对象且不进入打印',
    async (t) => {
      const clicks = []
      let release
      const link = {
        href: '',
        download: '',
        removed: false,
        click() {
          clicks.push([this.href, this.download])
        },
        remove() {
          this.removed = true
        },
      }
      mockGlobals(t, {
        window: denied
          ? {
              async showSaveFilePicker() {
                throw new DOMException('blocked', 'SecurityError')
              },
            }
          : {},
        document: {
          createElement(tag) {
            assert.equal(tag, 'a')
            return link
          },
          body: {
            append(node) {
              assert.equal(node, link)
            },
          },
        },
        fetch: async () => new Response(bytes),
      })
      const revoke = URL.revokeObjectURL
      t.mock.method(URL, 'revokeObjectURL', (value) => {
        release = value
        revoke(value)
      })
      const timer = setTimeout
      t.mock.method(globalThis, 'setTimeout', (fn, ms) => (ms === 5000 ? fn() : timer(fn, ms)))
      assert.equal(await saveResume(path, name), 'downloaded')
      assert.equal(clicks.length, 1)
      assert.match(clicks[0][0], /^blob:/)
      assert.equal(clicks[0][1], name)
      assert.equal(release, clicks[0][0])
      assert.equal(link.removed, true)
    },
  )

test('E5 · 404 或返回 HTML 时不打开可写流，不能用错误页覆盖用户的文件', async (t) => {
  let writes = 0
  mockGlobals(t, {
    window: {
      async showSaveFilePicker() {
        return {
          async createWritable() {
            writes++
          },
        }
      },
    },
    fetch: async () => new Response('missing', { status: 404 }),
  })
  await assert.rejects(saveResume(path, name), /读取失败/)
  globalThis.fetch = async () =>
    new Response('<!doctype html>', { headers: { 'Content-Type': 'application/pdf' } })
  await assert.rejects(saveResume(path, name), /文件格式错误/)
  assert.equal(writes, 0)
})

test('E5 · 写盘失败中止流，不误报保存成功', async (t) => {
  const actions = []
  mockGlobals(t, {
    window: {
      async showSaveFilePicker() {
        return {
          async createWritable() {
            return {
              async write() {
                throw new Error('write failed')
              },
              async close() {
                actions.push('close')
              },
              async abort() {
                actions.push('abort')
              },
            }
          },
        }
      },
    },
    fetch: async () => new Response(bytes),
  })
  await assert.rejects(saveResume(path, name), /write failed/)
  assert.deepEqual(actions, ['abort'])
})
