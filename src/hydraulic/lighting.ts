import { useLayoutEffect, useState } from 'react'

export type Light = 'day' | 'uv'
export const LIGHT_KEY = 'sluice:light'

/** `?light=uv` wins over the stored choice, so a link can show either lamp. */
function readLight(): Light {
  const requested = new URLSearchParams(location.search).get('light')
  if (requested) return requested === 'uv' ? 'uv' : 'day'
  try {
    return localStorage.getItem(LIGHT_KEY) === 'uv' ? 'uv' : 'day'
  } catch {
    return 'day'
  }
}

export function useLight(): [Light, () => void] {
  const [light, setLight] = useState(readLight)
  useLayoutEffect(() => {
    document.documentElement.dataset.light = light
  }, [light])
  function toggle() {
    const next = light === 'uv' ? 'day' : 'uv'
    setLight(next)
    try {
      localStorage.setItem(LIGHT_KEY, next)
    } catch {
      // Blocked storage: the lamp still works for this visit.
    }
    // The parameter would undo this choice on reload.
    const url = new URL(location.href)
    if (!url.searchParams.has('light')) return
    url.searchParams.delete('light')
    history.replaceState(null, '', url.pathname + url.search + url.hash)
  }
  return [light, toggle]
}
