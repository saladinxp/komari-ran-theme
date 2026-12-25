import { useEffect, useRef, useState } from 'react'

/**
 * useElementWidth — observes the rendered width of a target element via
 * ResizeObserver, returns it in CSS pixels.
 *
 * Pass the returned ref to a wrapper element that occupies 100% of the
 * available width. Pre-mount, returns `initial` so the first render has
 * a sensible default for SVG viewBox calculations.
 *
 * The element may appear later than the component: pages render a loading
 * shell first, so the ref is checked after every render, not only on mount.
 */
export function useElementWidth<T extends HTMLElement = HTMLDivElement>(
  initial = 400,
): [React.RefObject<T | null>, number] {
  const ref = useRef<T | null>(null)
  const observed = useRef<{ el: T; ro: ResizeObserver } | null>(null)
  const [width, setWidth] = useState(initial)

  useEffect(() => {
    const el = ref.current
    if (el === (observed.current?.el ?? null)) return
    observed.current?.ro.disconnect()
    observed.current = null
    if (!el) return

    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width ?? 0
      if (w > 0) setWidth(w)
    })
    ro.observe(el)
    observed.current = { el, ro }
    const cw = el.getBoundingClientRect().width
    if (cw > 0) setWidth(cw)
  })

  useEffect(
    () => () => {
      observed.current?.ro.disconnect()
      observed.current = null
    },
    [],
  )

  return [ref, width]
}
