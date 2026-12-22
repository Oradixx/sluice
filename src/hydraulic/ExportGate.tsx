import { useMemo, useRef } from 'react'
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
  const gateX = Math.round(width * 0.5)
  const key = families.join()
  const scene = useMemo(
    () => layoutOutlet(width, height, width < 768 ? 16 : 20.5, gateX, key ? (key.split(',') as Family[]).map(dyeOf) : [], open),
    [width, height, gateX, key, open],
  )
  return (
    <div
      className={'outlet' + (open ? '' : ' shut')}
      ref={ref}
      role="img"
      aria-label={open ? 'Export gate open: the plan is ready to deploy' : 'Export gate closed: critical warnings hold the plan back'}
    >
      <HydraulicCanvas scene={scene} light={light} />
      <i className="leaf" style={{ left: gateX }} />
    </div>
  )
}
