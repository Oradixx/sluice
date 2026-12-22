import { useEffect, useMemo, useState, type RefObject } from 'react'
import type { AuthorRoleId, Family } from '../types'
import { layoutRail, type RailLane } from './geometry'
import { HydraulicCanvas } from './HydraulicCanvas'
import type { Light } from './lighting'

const WIDTH = 52

type Props = {
  /** Holds one `[data-lane]` element per role. */
  list: RefObject<HTMLElement | null>
  lanes: { role: AuthorRoleId; family?: Family | undefined; wet: boolean }[]
  host?: Family | undefined
  light: Light
  live: boolean
  paused: boolean
}
/** A vertical supply channel beside the role list. It follows the rows as they expand. */
export function SupplyRail({ list, lanes, host, light, live, paused }: Props) {
  const [rows, setRows] = useState<{ height: number; y: Record<string, number> }>({ height: 0, y: {} })
  // Not a layout effect: the parent's ref is attached after this child mounts.
  useEffect(() => {
    const el = list.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const measure = () => {
      if (!el.clientHeight) return
      const y: Record<string, number> = {}
      for (const lane of el.querySelectorAll<HTMLElement>('[data-lane]')) {
        const node = lane.querySelector<HTMLElement>('.node')
        if (node) y[lane.dataset.lane!] = node.offsetTop + node.offsetHeight / 2
      }
      setRows((old) => (old.height === el.clientHeight && JSON.stringify(old.y) === JSON.stringify(y) ? old : { height: el.clientHeight, y }))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [list])
  const key = JSON.stringify(lanes)
  const scene = useMemo(() => {
    const placed = (JSON.parse(key) as Props['lanes']).flatMap((l): RailLane[] => (rows.y[l.role] === undefined ? [] : [{ ...l, y: rows.y[l.role] }]))
    return layoutRail(WIDTH, rows.height, placed, host)
  }, [key, rows, host])
  return <HydraulicCanvas className="rail" scene={scene} light={light} live={live} paused={paused} />
}
