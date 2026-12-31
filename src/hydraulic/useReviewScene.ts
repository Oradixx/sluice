import { useLayoutEffect, useState, type RefObject } from 'react'
import { dyeOf } from './dyes'
import { polyline, type Basin, type Canal, type Scene } from './geometry'
import type { Family, OrchestrationPlan } from '../types'

/** CSS lays out the real buttons first. Carve exactly inside their focus rings. */
function measureReviews(table: HTMLElement): Scene {
  const box = table.getBoundingClientRect()
  const scene: Scene = { width: box.width, height: box.height, k: 1, shapes: [], inks: [] }
  for (const row of table.querySelectorAll('article')) {
    const [author, preferred, next] = Array.from(row.querySelectorAll<HTMLElement>('.ring'), (ring) => {
      const rect = ring.getBoundingClientRect()
      const x = rect.left - box.left
      const inset = rect.height / 2
      const basin: Basin = {
        kind: 'basin', id: ring.parentElement!.id, r: inset - 4,
        x0: x + inset, x1: x + rect.width - inset, y: rect.top - box.top + inset,
      }
      scene.shapes.push(basin)
      const family = ring.dataset.family as Family | undefined
      if (family) scene.inks.push({ kind: 'basin', id: basin.id, basin, color: dyeOf(family) })
      return { basin, family }
    })
    const from = author.basin
    // In a single column the two basins overlap horizontally.
    const vertical = from.x1 + from.r > preferred.basin.x0 - preferred.basin.r
    if (vertical) scene.k = 0.8
    const fork = from.x1 + (preferred.basin.x0 - from.x1) * 0.28
    function branch(to: Basin, backup: boolean): Canal {
      const pts = vertical
        ? polyline(['M', from.x0, from.y], ['L', from.x0, to.y - 28], ['C', from.x0, to.y, from.x0 + 14, to.y, to.x0, to.y])
        : polyline(['M', from.x1, from.y], ['L', fork, from.y], ['C', (fork + to.x0) / 2, from.y, (fork + to.x0) / 2, to.y, to.x0, to.y])
      return { kind: 'canal', id: 'to-' + to.id, pts, r: (backup ? 5 : 8) * scene.k }
    }
    const main = branch(preferred.basin, false)
    scene.shapes.push(main)
    if (next) scene.shapes.push(branch(next.basin, true))
    if (preferred.family) {
      const a = dyeOf(author.family!)
      const b = dyeOf(preferred.family)
      scene.inks.unshift({ ...main, stops: [[0, a], [0.32, a], [0.86, b], [1, b]] })
    }
  }
  return scene
}

export function useReviewScene(table: RefObject<HTMLDivElement | null>, plan: OrchestrationPlan, paused: boolean) {
  const [scene, setScene] = useState<Scene>()
  useLayoutEffect(() => {
    const el = table.current
    if (paused || !el) return
    const measure = () => {
      if (el.clientWidth) setScene(measureReviews(el))
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    for (const node of el.querySelectorAll('button')) observer.observe(node)
    return () => observer.disconnect()
  }, [table, paused, plan])
  return scene
}
