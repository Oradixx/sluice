import { useLayoutEffect, useState, type RefObject } from 'react'

/** Content-box size of an element. Falls back to `initial` where layout is unavailable. */
export function useSize(ref: RefObject<HTMLElement | null>, initial: { width: number; height: number }) {
  const [size, setSize] = useState(initial)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => {
      if (!el.clientWidth) return
      const next = { width: el.clientWidth, height: el.clientHeight }
      setSize((old) => (old.width === next.width && old.height === next.height ? old : next))
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [ref])
  return size
}
