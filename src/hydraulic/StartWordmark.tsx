import { useEffect, useMemo, useRef, useState } from 'react'
import type { Family } from '../types'
import { dyeOf } from './dyes'
import { layoutWordmark } from './geometry'
import { HydraulicCanvas } from './HydraulicCanvas'
import type { Light } from './lighting'
import { useSize } from './useSize'

/** The canvas reaches past the hero, so that the glow fades out instead of ending on an edge. */
const BLEED = 48

/** The name, carved as one canal that never stops running. Each family the user owns adds its dye to the stream. */
export function StartWordmark({ families, light }: { families: Family[]; light: Light }) {
  const ref = useRef<HTMLDivElement>(null)
  const { width, height } = useSize(ref, { width: 1280, height: 340 })
  const word = useMemo(() => layoutWordmark(width, height, BLEED), [width, height])
  const key = families.join()
  // The form scrolls the name away. Nobody sees that water, so it stops.
  const [away, setAway] = useState(false)
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(([entry]) => setAway(!entry.isIntersecting))
    observer.observe(ref.current!)
    return () => observer.disconnect()
  }, [])
  const scene = useMemo(
    () => ({
      width,
      height,
      k: Math.max(0.62, Math.min(1.1, (height - 2 * BLEED) / 230)),
      shapes: word.shapes,
      inks: word.pour(key ? (key.split(',') as Family[]).map(dyeOf) : []),
    }),
    [width, height, word, key],
  )
  return (
    <div className="wordmark" ref={ref} data-families={key}>
      <HydraulicCanvas scene={scene} light={light} drift paused={away} />
    </div>
  )
}
