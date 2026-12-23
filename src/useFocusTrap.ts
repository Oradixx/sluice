import { useEffect, type RefObject } from 'react'

/**
 * Moves focus into a panel when it opens, and back to the control named by `returnTo` when
 * it closes. A modal panel also keeps Tab inside.
 */
export function useFocusTrap(ref: RefObject<HTMLElement | null>, returnTo: string, modal: boolean) {
  useEffect(() => {
    ref.current?.querySelector('button')?.focus()
    return () => document.getElementById(returnTo)?.focus()
  }, [ref, returnTo])
  useEffect(() => {
    if (!modal) return
    function trap(e: KeyboardEvent) {
      const panel = ref.current
      if (!panel || e.key !== 'Tab' || document.querySelector('dialog[open]')) return
      const controls = Array.from(
        panel.querySelectorAll<HTMLElement>('button:enabled,input:enabled,select:enabled,summary,a[href]'),
      ).filter((el) => el.getClientRects().length)
      const [first, last] = [controls[0], controls.at(-1)]
      const [edge, target] = e.shiftKey ? [first, last] : [last, first]
      if (panel.contains(document.activeElement) && document.activeElement !== edge) return
      e.preventDefault()
      target?.focus()
    }
    window.addEventListener('keydown', trap)
    return () => window.removeEventListener('keydown', trap)
  }, [ref, modal])
}
