import { useMemo, useRef, type CSSProperties } from 'react'
import type { Family } from '../types'
import { dyeOf } from './dyes'
import { layoutOutlet } from './geometry'
import { HydraulicCanvas } from './HydraulicCanvas'
import type { Light } from './lighting'
import { useSize } from './useSize'

/** The outlet of the whole table. A draft holds the water behind a shut gate. */
export function ExportGate({ open, families, light }: { open: boolean; families: Family[]; light: Light }) {
  const ref = useRef<HTMLDivElement>(null)
  const { width, height } = useSize(ref, { width: 1280, height: 156 })
  // On a phone the download button reaches the middle.
  const gateX = Math.round(width * (width < 768 ? 0.84 : 0.5))
  const r = width < 768 ? 16 : 20.5
  const key = families.join()
  const scene = useMemo(
    () => layoutOutlet(width, height, r, gateX, key ? (key.split(',') as Family[]).map(dyeOf) : [], open),
    [width, height, r, gateX, key, open],
  )
  return (
    <div
      className={'outlet' + (open ? '' : ' shut')}
      ref={ref}
      style={{ '--r': `${r}px`, '--x': `${gateX}px` } as CSSProperties}
      role="img"
      aria-label={open ? 'Export gate open: the plan is ready to deploy' : 'Export gate closed: critical warnings hold the plan back'}
    >
      <HydraulicCanvas scene={scene} light={light} />
      <i className="plate" />
      <i className="plate low" />
      <i className="pier" />
      <i className="pier low" />
    </div>
  )
}
