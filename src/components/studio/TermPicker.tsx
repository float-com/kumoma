import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Check, ChevronDown, Pin, Plus, X } from 'lucide-react'
import {
  mergeTerms,
  termIssue,
  termKey,
  termRules,
  type Selection,
  type Term,
  type TermKind,
} from './publicationTerms'

type Props = {
  name: TermKind
  options: Term[]
  selection: Selection
  onChange: (next: Selection) => void
  open: boolean
  setOpen: (open: boolean) => void
}

export default function TermPicker({ name, options, selection, onChange, open, setOpen }: Props) {
  const { values, input } = selection
  const { label, limit } = termRules[name]
  const id = 'publish-' + name
  const field = useRef<HTMLInputElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const composing = useRef(false)
  const [active, setActive] = useState(-1)
  const key = (s: string) => termKey(name, s)
  const selected = new Set(values.map(key))
  const full = selected.size >= limit
  const query = input.trim()
  const search = query.toLowerCase()
  const matches =
    open && search ? options.filter((item) => item.name.toLowerCase().includes(search)) : options
  const issue = termIssue(name, query ? mergeTerms(name, values, input, options) : values)
  const create =
    query &&
    !issue &&
    !(name === 'columns' && query === '未分类') &&
    !selected.has(key(query)) &&
    !matches.some((item) => key(item.name) === key(query))
  const rows = create ? [...matches, { name: query, count: 0, pinned: false }] : matches

  // 只移动表单的滚动区，不移动页面或固定操作栏。软键盘与标签换行也会改变可用高度。
  useLayoutEffect(() => {
    const list = menu.current
    const scroll = list?.closest<HTMLElement>('.publish-scroll')
    if (!open || !list || !scroll) return
    function fit() {
      if (!list || !scroll) return
      list.style.setProperty('--menu-space', Math.max(40, scroll.clientHeight - 60) + 'px')
      const area = scroll.getBoundingClientRect()
      const bottom = list.getBoundingClientRect().bottom - area.bottom
      const top = (field.current?.getBoundingClientRect().top ?? area.top) - area.top
      if (bottom > -6) scroll.scrollTop += bottom + 6
      else if (top < 0) scroll.scrollTop += top
    }
    fit()
    const resize = new ResizeObserver(fit)
    resize.observe(scroll)
    return () => resize.disconnect()
  }, [open, values.length, rows.length, issue])
  useLayoutEffect(() => {
    if (open && active >= 0) menu.current?.children[active]?.scrollIntoView({ block: 'nearest' })
  }, [open, active])

  function edit(text: string, isComposing: boolean) {
    setOpen(true)
    setActive(-1)
    if (!isComposing && /[,，、]/.test(text)) {
      const next = mergeTerms(name, values, text, options)
      // 超限时保留整段输入，让作者修正，不静默截断批量粘贴的词。
      if (!termIssue(name, next)) return onChange({ values: next, input: '' })
    }
    onChange({ values, input: text })
  }
  function toggle(value: string) {
    const next = selected.has(key(value)) ? values.filter((v) => key(v) !== key(value)) : [...values, value]
    if (next.length > limit) return
    onChange({ values: next, input: '' })
    setActive(-1)
    field.current?.focus({ preventScroll: true })
  }
  function navigate(event: KeyboardEvent<HTMLInputElement>) {
    if (composing.current || event.nativeEvent.isComposing) return
    if (event.key === 'Escape' && open) {
      event.preventDefault()
      event.stopPropagation()
      setOpen(false)
      setActive(-1)
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      setOpen(true)
      const direction = event.key === 'ArrowDown' ? 1 : -1
      let index = active < 0 && direction < 0 ? 0 : active
      for (let count = 0; count < rows.length; count++) {
        index = (index + direction + rows.length) % rows.length
        if (!full || selected.has(key(rows[index].name))) {
          setActive(index)
          break
        }
      }
    } else if (event.key === 'Enter') {
      event.preventDefault()
      if (open && rows[active]) toggle(rows[active].name)
      else if (query && !issue) {
        onChange({ values: mergeTerms(name, values, input, options), input: '' })
        setActive(-1)
      }
    } else if (event.key === 'Tab') {
      setOpen(false)
      setActive(-1)
    }
  }

  return (
    <div className="term-picker">
      <div className="term-heading">
        <label htmlFor={id}>{label}</label>
        <small>
          {values.length} / {limit}
        </small>
      </div>
      <div className="term-chips">
        {!values.length && (
          <small>{name === 'columns' ? '首个为主分类，留空为未分类' : '可选择多个标签'}</small>
        )}
        {values.map((value, index) => (
          <button
            key={value}
            type="button"
            aria-label={`移除${label}${value}`}
            onClick={() => onChange({ values: values.filter((v) => v !== value), input })}
          >
            {name === 'columns' && !index && <b>主</b>}
            <span>
              {name === 'tags' && '#'}
              {value}
            </span>
            <X size={14} aria-hidden />
          </button>
        ))}
      </div>
      {(issue || full) && (
        <small className="term-hint" role="status" id={id + '-hint'}>
          {issue || `已选满 ${limit} 个${label}，可先移除再添加。`}
        </small>
      )}
      <div className="term-box">
        <input
          ref={field}
          id={id}
          name={name}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-invalid={!!issue}
          aria-describedby={issue || full ? id + '-hint' : undefined}
          aria-controls={open ? id + '-list' : undefined}
          aria-activedescendant={open && rows[active] ? id + '-' + active : undefined}
          autoComplete="off"
          placeholder={`搜索或新建${label}，逗号添加`}
          value={input}
          onClick={() => setOpen(true)}
          onFocus={() => setOpen(true)}
          onBlur={() => {
            setOpen(false)
            setActive(-1)
          }}
          onCompositionStart={() => {
            composing.current = true
          }}
          onCompositionEnd={(event) => {
            composing.current = false
            edit(event.currentTarget.value, false)
          }}
          onChange={(event) => edit(event.target.value, composing.current)}
          onKeyDown={navigate}
        />
        <ChevronDown size={15} aria-hidden />
        {open && (
          <div
            role="listbox"
            aria-label={label + '候选'}
            aria-multiselectable="true"
            className="term-list"
            ref={menu}
            id={id + '-list'}
            onMouseDown={(e) => e.preventDefault()}
          >
            {rows.map((option, index) => {
              const checked = selected.has(key(option.name))
              const adding = index === matches.length
              return (
                <button
                  key={option.name}
                  type="button"
                  role="option"
                  tabIndex={-1}
                  id={id + '-' + index}
                  aria-selected={checked}
                  data-active={active === index}
                  disabled={full && !checked}
                  onClick={() => toggle(option.name)}
                >
                  {adding ? (
                    <>
                      <Plus size={15} aria-hidden />
                      <span>
                        新建{label}「{option.name}」
                      </span>
                    </>
                  ) : (
                    <>
                      {option.pinned && <Pin size={13} aria-label="置顶" />}
                      <span>
                        {name === 'tags' && '#'}
                        {option.name} <small>· {option.count}</small>
                      </span>
                      {checked && <Check size={16} aria-hidden />}
                    </>
                  )}
                </button>
              )
            })}
            {!rows.length && <small>{query ? '暂无匹配项，请检查输入' : '暂无候选，可直接输入新词'}</small>}
          </div>
        )}
      </div>
    </div>
  )
}
