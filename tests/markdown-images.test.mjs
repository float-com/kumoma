import test from 'node:test'
import assert from 'node:assert/strict'
import { imageReference } from '../src/lib/imageReferences.ts'
import { mathLexer } from '../src/lib/mathTokens.ts'
import { imageMarkdown, interleaveImages, localImages, richPaste } from '../src/lib/pasteMarkdown.ts'

test('图片只加载合法根路径与 HTTP(S)，协议相对地址补全，签名参数不进入提示', () => {
  for (const url of ['/images/a.webp#pic_left', 'https://test.example/a.png', 'http://localhost:4321/a.gif'])
    assert.equal(imageReference(url).url, url)
  assert.equal(imageReference('//img.example/a').url, 'https://img.example/a')
  assert.equal(
    imageReference('https://cdn.example/pic?signature=private#abc').summary,
    'https://cdn.example/pic',
  )
  for (const path of ['//bad host/a', '///x', '//a..com/1', '//a:0/url', '//user@site/a', '/images/a b.png'])
    assert.equal(imageReference(path).url, null, path)
  for (const bad of [
    'javascript:alert(1)',
    'JaVa\nscript:1',
    'vbscript:foo',
    'data:text/html,<b>abc</b>',
    'data:image/svg+xml,bad',
  ]) {
    const ref = imageReference(bad)
    assert.deepEqual(ref, { reason: 'unsafe', url: null, summary: '' })
    assert.equal(imageMarkdown('测试', bad), '![测试]()')
  }
})

test('仅统计正文中的本机图，标题、空格、Windows、blob 和引用式语法共用同一解析器', () => {
  for (const path of [
    './a.png',
    'img/1.png',
    'C:\\pic\\b.png',
    'file:///tmp/a.png',
    'blob:https://test.example/123',
    './My gallery/pic (2).png',
  ]) {
    assert.equal(localImages('首段 ![说明](' + path + ') 尾段'), 1, path)
    assert.equal(imageReference(path).reason, 'local')
  }
  assert.equal(imageReference('C:\\Users\\user\\photo.png').summary, '…/photo.png')
  const md = [
    '![正常图](/uploads/a.png "标题") ![正常图](//host/a.png)',
    '`![代码里的图](./a.png)`',
    '```md',
    '![围栏](./b.png)',
    '```',
    '\\![转义](./c.png)',
    '![本地图][pic]',
    '',
    '[pic]: ./1.jpg',
  ].join('\n')
  assert.equal(localImages(md), 1)
  assert.equal(richPaste(md, '<img src="irrelevant">'), undefined)
})

test('富文本还原保留段落、选区文本和图片顺序，无纯文本时保留 HTML 提取的文本', () => {
  const images = [imageMarkdown('一', './a.png'), imageMarkdown('二', '//cdn.example/b.png')]
  const input = ['首段\n', '中段\n', '末段']
  const result = interleaveImages('首段\n中段\n末段', input, images)
  assert.match(
    result,
    /^首段\s+!\[一\]\(\.\/a.png\)\s+中段\s+!\[二\]\(https:\/\/cdn.example\/b.png\)\s+末段$/,
  )
  assert.match(interleaveImages('', input, images), /首段[\s\S]+中段[\s\S]+末段/)
  assert.ok(interleaveImages('原始文字', ['前', '后'], ['![图片](./1.jpg)']).startsWith('原始文字'))
  const escaped = imageMarkdown('文字](https://b.example)![注入', 'file:///C:/a b.png')
  const tokens = mathLexer('test-').lex(escaped)[0].tokens
  assert.equal(tokens.length, 1)
  assert.equal(tokens[0].type, 'image')
  assert.equal(tokens[0].href, 'file:///C:/a b.png')
  assert.equal(localImages(escaped), 1)
})

test('浏览器补全的写作台临时地址还原为本机占位，外部和同源公开图片地址不变', () => {
  const base = 'http://localhost:4321/studio/'
  const md = imageMarkdown('本机', base + 'folder/pic.png', base)
  assert.equal(md, '![本机](./folder/pic.png)')
  assert.equal(localImages(md), 1)
  for (const url of ['https://photos.example/studio/f.png', 'http://localhost:4321/uploads/f.png']) {
    assert.equal(imageMarkdown('图', url, base), '![图](' + url + ')')
  }
  assert.equal(interleaveImages('甲\n乙', ['甲', '乙'], [md]), '甲\n\n' + md + '\n\n乙')
  assert.equal(interleaveImages('甲\r\n乙', ['甲', '乙'], [md]), '甲\n\n' + md + '\n\n乙')
})
