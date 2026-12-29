import { BookOpenText, FileText, FileUp, ListTree, Palette, X } from 'lucide-react'
import { useEffect, useRef } from 'react'
import type { OutlineItem } from '../../lib/scrollSync'
import ArticleLibrary, { ImportMarkdown, MarkdownRetry } from './ArticleLibrary'
import StylePicker from './StylePicker'
import type { ArticleModel } from './useArticleDraft'

const drawers = [
  ['articles', '文章', '切换文章', FileText],
  ['outline', '目录', '文章目录', ListTree],
  ['styles', '样式', '文章样式', Palette],
  ['import', '导入', '导入 Markdown', FileUp],
  ['syntax', '语法', '语法速查', BookOpenText],
] as const
export type Drawer = (typeof drawers)[number][0]

const examples = [
  [
    '文字与标题',
    [
      ['标题', '## 二级标题'],
      ['粗体', '**重点文字**'],
      ['斜体', '*斜体文字*'],
      ['删除线', '~~已删除~~'],
      ['引用', '> 一段引用文字'],
    ],
  ],
  [
    '代码与图表',
    [
      ['行内代码', '`print()`'],
      ['代码块', '```python\nprint("Kumoma")\n```'],
      ['表格', '| 字段 | 说明 |\n| --- | --- |\n| name | 云隙 |'],
      ['Mermaid 流程图', '```mermaid\nflowchart LR\n  A[草稿] --> B[发布]\n```'],
    ],
  ],
  [
    '列表与链接',
    [
      ['任务列表', '- [x] 整理素材\n- [ ] 完成文章'],
      ['无序列表', '- 第一项\n- 第二项'],
      ['有序列表', '1. 第一项\n2. 第二项'],
      ['链接', '[云隙](/)'],
      ['图片', '![云隙印章](/images/placeholders/seal.svg)'],
    ],
  ],
  ['快捷键速览', [['保存和排版', '`Ctrl+S` 保存 · `Ctrl+B` 粗体\n`Ctrl+I` 斜体 · `Ctrl+K` 链接']]],
] as const

type Props = {
  model: ArticleModel
  drawer: Drawer | null
  narrow: boolean
  headings: OutlineItem[]
  toggle: (key: Drawer | null) => void
  pick: (slug: string) => void
  jump: (index: number) => void
  insert: (snippet: string) => void
  disabled: boolean
  showPreview: () => void
}
export default function EditorSidebar({
  model,
  drawer,
  narrow,
  headings,
  toggle,
  pick,
  jump,
  insert,
  disabled,
  showPreview,
}: Props) {
  const panel = useRef<HTMLElement>(null)
  const rail = useRef<HTMLDivElement>(null)
  const current = drawers.find((d) => d[0] === drawer)
  useEffect(() => {
    if (!drawer) return
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('dialog[open]')) return
      e.preventDefault()
      rail.current?.querySelector<HTMLButtonElement>('[aria-expanded=true]')?.focus()
      toggle(null)
    }
    document.addEventListener('keydown', escape)
    return () => document.removeEventListener('keydown', escape)
  }, [drawer, toggle])
  useEffect(() => {
    if (drawer) panel.current?.focus({ preventScroll: true })
  }, [drawer])
  return (
    <>
      {drawer && narrow && (
        <button type="button" className="drawer-scrim" aria-label="收起侧栏" onClick={() => toggle(null)} />
      )}
      {current && (
        <aside
          key={drawer}
          ref={panel}
          id="writer-drawer"
          className="writer-drawer"
          aria-label={current[2]}
          tabIndex={-1}
        >
          <header>
            <h2>{current[2]}</h2>
            {drawer === 'outline' && <small>{headings.length} 节</small>}
            <button type="button" aria-label="关闭抽屉" onClick={() => toggle(null)}>
              <X size={17} />
            </button>
          </header>
          <div className="drawer-content">
            {drawer === 'articles' && <ArticleLibrary model={model} compact open={pick} />}
            {drawer === 'outline' && (
              <nav className="writer-outline" aria-label="实时标题">
                {!headings.length && <p>用 # 到 ###### 起一行标题，目录就会出现在这里。</p>}
                {headings.map((h, i) => (
                  <button
                    key={h.line}
                    type="button"
                    onClick={() => jump(i)}
                    style={{ paddingInlineStart: 9 + (h.level - 1) * 12 }}
                  >
                    <span>{h.title}</span>
                    <small>L{h.line}</small>
                  </button>
                ))}
              </nav>
            )}
            {drawer === 'styles' && (
              <>
                <StylePicker
                  value={model.draft.style_preset}
                  disabled={model.readOnly}
                  onChange={(style_preset) => {
                    model.update({ style_preset })
                    showPreview()
                  }}
                />
                <p className="drawer-note">选择的样式会随文章保存。右上角的日夜切换只改变写作环境。</p>
              </>
            )}
            {drawer === 'import' && (
              <>
                <ImportMarkdown model={model} dropzone />
                <MarkdownRetry model={model} />
                <div className="drawer-note">
                  <p>导入 CSDN 或本地 Markdown 后默认保存为草稿。私密稿保留“仅自己可见”。</p>
                  <p>
                    优先读取 YAML
                    文件头，缺少标题时使用首个一级标题或文件名。与标题重复的首行会在文件导入时合并。
                  </p>
                  <p>原文件保持不变，图片沿用原链接。直接粘贴到正文可完整保留首行。</p>
                </div>
              </>
            )}
            {drawer === 'syntax' && (
              <div className="syntax-guide">
                {examples.map(([group, items]) => (
                  <section key={group}>
                    <h3>{group}</h3>
                    {items.map(([label, example]) => (
                      <div key={label}>
                        <b>{label}</b>
                        <button
                          type="button"
                          aria-label={'插入' + label}
                          disabled={disabled}
                          onClick={() => insert(example)}
                        >
                          插入
                        </button>
                        <pre>{example}</pre>
                      </div>
                    ))}
                  </section>
                ))}
              </div>
            )}
          </div>
        </aside>
      )}
      <div className="writer-rail" role="group" aria-label="写作辅助" ref={rail}>
        {drawers.map(([key, name, title, Icon]) => (
          <button
            key={key}
            type="button"
            title={title}
            aria-expanded={drawer === key}
            aria-controls={drawer === key ? 'writer-drawer' : undefined}
            onClick={() => toggle(key)}
          >
            <Icon size={19} strokeWidth={1.7} />
            {name}
          </button>
        ))}
      </div>
    </>
  )
}
