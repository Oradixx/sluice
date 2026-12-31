import { useEffect, type RefObject } from 'react'

/**
 * Moves focus into a panel when it opens, and back to the control named by `returnTo` when
 * it closes with the focus inside. A modal panel also keeps Tab inside.
 */
export function useFocusTrap(ref: RefObject<HTMLElement | null>, returnTo: string, modal: boolean) {
  useEffect(() => {
    ref.current?.querySelector('button')?.focus()
    return () => {
      // The panel is gone by now. If the focus was elsewhere, on the control that closed it, leave it there.
      if (document.activeElement === document.body) document.getElementById(returnTo)?.focus()
    }
  }, [ref, returnTo])
  useEffect(() => {
    if (!modal) return
    function trap(e: KeyboardEvent) {
      const panel = ref.current
      if (!panel || e.key !== 'Tab' || document.querySelector('dialog[open]')) return
      const controls = Array.from(
        panel.querySelectorAll<HTMLElement>('button:enabled,input:enabled,select:enabled,summary,a[href]'),
      ).filter((el) => el.getClientRects().length)
      // The browser tabs to one radio per group: the checked one, else the first.
      const stops = controls.filter((el) => {
        if (!(el instanceof HTMLInputElement) || el.type !== 'radio' || !el.name) return true
        const group = controls.filter((o): o is HTMLInputElement => o instanceof HTMLInputElement && o.type === 'radio' && o.name === el.name)
        return el === (group.find((o) => o.checked) ?? group[0])
      })
      if (!stops.length) {
        // Nothing to tab to: hold the focus on the panel itself.
        e.preventDefault()
        panel.tabIndex = -1
        return panel.focus()
      }
      const [first, last] = [stops[0], stops.at(-1)]
      const [edge, target] = e.shiftKey ? [first, last] : [last, first]
      const focused = document.activeElement
      if (focused !== panel && panel.contains(focused) && focused !== edge) return
      e.preventDefault()
      target?.focus()
    }
    window.addEventListener('keydown', trap)
    return () => window.removeEventListener('keydown', trap)
  }, [ref, modal])
}
