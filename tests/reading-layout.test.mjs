import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const source = (file) => readFileSync(new URL('../src/' + file, import.meta.url), 'utf8')
const blog = source('styles/blog.css')

// 容器与样式约束由 Node 检查，最终的触控命中与键盘焦点由浏览器实测。
for (const [file, body, end] of [
  ['layouts/BlogLayout.astro', 'class="prose"', '<slot name="series"'],
  ['components/blog/OnlineReader.tsx', '<MarkdownView', '<SeriesLinks'],
]) {
  test('R01 吸顶范围止于正文，文末操作在容器外 · ' + file, () => {
    const reader = source(file)
    const start = reader.search(/<div class(?:Name)?="article-body">/)
    assert.ok(start >= 0)
    const tags = reader.slice(start).matchAll(/<div\b[^>]*>|<\/div>/g)
    let depth = 0
    let stop = -1
    for (const tag of tags) {
      depth += tag[0] === '</div>' ? -1 : 1
      if (!depth) {
        stop = start + tag.index
        break
      }
    }
    const tools = reader.indexOf('"reading-tools"')
    assert.ok(start < tools && tools < reader.indexOf(body) && reader.indexOf(body) < stop)
    for (const marker of [end, '<ArticleLicense', '<Conversation']) assert.ok(reader.indexOf(marker) > stop)
    assert.doesNotMatch(blog, /\.article-body\s*\{[^}]*position:\s*(?!static\b)\w+/)
  })
}

test('R01 正文的可聚焦控件给窄屏吸顶条留出滚动边距', () => {
  const compact = blog.slice(blog.indexOf('@media (max-width: 940px)'))
  assert.match(compact, /\.article-body \.prose :is\([^)]*button[^)]*\)\s*\{[^}]*scroll-margin-top: 56px/)
})

test('R04 试玩按钮沿用基础热区，不在手机和平板断点间变小', () => {
  const css = source('styles/global.css')
  assert.match(css, /\.icon-button,\s*\.mini-button\s*\{[^}]*width: 36px;[^}]*height: 36px;/)
  assert.doesNotMatch(css, /\.controls \.icon-button\s*\{[^}]*(?:width|height): (?:[12]?\d|3[0-5])px/)
})

test('R06 手机竖屏和短横屏都扩大真实页脚链接，保留底部安全区', () => {
  const css = source('styles/audio.css')
  const rule = css.match(/@media \(max-width: 820px\), \(max-height: 460px\)\s*\{([\s\S]*?)\n\}/)?.[1]
  assert.ok(rule)
  assert.match(rule, /\.footer\s*\{[^}]*env\(safe-area-inset-bottom\)/)
  assert.match(rule, /\.footer > a\s*\{[^}]*min-height: 36px/)
  assert.match(rule, /\.footer > a\[href=['"]#top['"]\]\s*\{[^}]*min-width: 28px/)
})

test('R05 翻页链接的标签与标题共享一个点击盒，间距在链接内', () => {
  assert.match(blog, /\.post-neighbors a\s*\{[^}]*display: inline-flex;[^}]*flex-direction: column;[^}]*gap: 5px;/)
  assert.doesNotMatch(blog, /\.post-neighbors small\s*\{[^}]*margin-bottom:/)
  assert.match(blog, /\.post-neighbors div:last-child a\s*\{[^}]*align-items: flex-end/)
})
