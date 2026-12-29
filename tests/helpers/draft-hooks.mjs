// 仅为纯状态测试提供可控的 render / effect 边界。保存、API、版本与快照均使用实际模块。
export { Component, createElement, lazy, Suspense } from 'react'

let slots, cursor, effects

export function reset() {
  slots = []
  cursor = 0
  effects = []
}

export function unmount() {
  for (const slot of slots) slot?.current?.cleanup?.()
  reset()
}

export function render(component) {
  cursor = 0
  const model = component()
  for (const run of effects.splice(0)) run()
  return model
}

export function useRef(initial) {
  const index = cursor++
  return (slots[index] ??= { current: initial })
}

export function useState(initial) {
  const index = cursor++
  const slot = (slots[index] ??= { value: typeof initial === 'function' ? initial() : initial })
  return [
    slot.value,
    (value) => {
      slot.value = typeof value === 'function' ? value(slot.value) : value
    },
  ]
}

function changed(prev, next) {
  return !prev || !next || prev.length !== next.length || next.some((item, i) => !Object.is(item, prev[i]))
}

export function useCallback(fn, deps) {
  const slot = useRef()
  if (changed(slot.current?.deps, deps)) slot.current = { fn, deps }
  return slot.current.fn
}

export function useMemo(fn, deps) {
  const slot = useRef()
  if (changed(slot.current?.deps, deps)) slot.current = { value: fn(), deps }
  return slot.current.value
}

export function useEffect(fn, deps) {
  const slot = useRef()
  if (changed(slot.current?.deps, deps))
    effects.push(() => {
      slot.current?.cleanup?.()
      slot.current = { deps, cleanup: fn() }
    })
}

export const useLayoutEffect = useEffect
