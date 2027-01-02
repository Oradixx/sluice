import { expect, test } from 'vitest'
import { reviewCrossings } from '../scripts/review-crossings.ts'
import { fallbackReviewEdge, reviewEdge } from '../src/graph'
import { FAMILY_ORDER } from '../src/hydraulic/dyes'
import { basinFamily, type Basin, layoutTable, TABLE_ORDER, type TableInput } from '../src/hydraulic/geometry'
import type { Family } from '../src/types'

function layout(width: number, authors: Family[], options: Partial<TableInput> = {}) {
  return layoutTable({
    width, height: 760, heights: {},
    families: [...new Set(authors)],
    authorOf: (role) => authors[TABLE_ORDER.indexOf(role)],
    effortOf: () => 'high',
    backup: () => true,
    ...options,
  })
}

test.each([960, 1024, 1280, 1440, 390])('review canals never cross for any grouping at %i px', (width) => {
  // Each of the six gaps can split a group. Alternate families so every repeat needs its own basin.
  for (let mask = 0; mask < 1 << (TABLE_ORDER.length - 1); mask++) {
    let group = 0
    const authors = TABLE_ORDER.map((_, i) => {
      if (i && (mask & (1 << (i - 1)))) group++
      return FAMILY_ORDER[group % 2]
    })
    const map = layout(width, authors)
    const paths = Object.fromEntries(TABLE_ORDER.map(reviewEdge).map((id) => [id, map.edges[id]]))
    expect(new Set(Object.values(map.reviews)).size).toBe(group + 1)
    for (const [i, role] of TABLE_ORDER.entries()) {
      const id = map.reviews[role]!
      expect(basinFamily(id)).toBe(authors[i])
      expect(map.basins[id]).toBeDefined()
      expect(map.edges[reviewEdge(role)].length).toBeGreaterThan(1)
    }
    expect(reviewCrossings(paths), authors.join(' ')).toEqual([])
  }
})

test.each([960, 1440, 390])('diversions reach the nearest matching basin without crossing dry drains at %i px', (width) => {
  const authors: Family[] = ['openai', 'anthropic', 'anthropic', 'google', 'openai', 'google', 'anthropic']
  const families: Family[] = [...new Set(authors), 'other']
  for (const role of ['orchestrator', ...TABLE_ORDER] as const) {
    for (const family of families) {
      const fallback = role !== 'orchestrator'
      const map = layout(width, authors, { families, trace: { role, family, fallback } })
      const edge = fallback ? fallbackReviewEdge(role) : reviewEdge(role)
      const route = map.edges[edge]
      const target = map.basins[map.reviews[role]!]
      const [x, y] = route.at(-1)!
      expect(basinFamily(target.id)).toBe(family)
      expect(Math.hypot(x - Math.max(target.x0, Math.min(target.x1, x)), y - target.y)).toBeLessThan(target.r)
      if (authors[TABLE_ORDER.indexOf(role)] !== family) {
        // Direct work enters from the left (wide) or above every specialist (tall).
        const origin = fallback ? route[0] : [0, 0]
        const distance = (b: Basin) => map.wide ? Math.abs((b.x0 + b.x1) / 2 - origin[0]) : Math.abs(b.y - origin[1])
        const candidates = Object.values(map.basins).filter((b) => basinFamily(b.id) === family)
        expect(distance(target)).toBe(Math.min(...candidates.map(distance)))
      }
      const paths = Object.fromEntries(TABLE_ORDER.filter((r) => r !== role).map(reviewEdge).map((id) => [id, map.edges[id]]))
      expect(reviewCrossings({ ...paths, [edge]: route }), `${role} → ${family}`).toEqual([])
    }
  }
})

test('backup-only families can wrap without crowding the seven specialist groups', () => {
  const authors = TABLE_ORDER.map((_, i) => FAMILY_ORDER[i % 2])
  const heights = Object.fromEntries(FAMILY_ORDER.map((family) => [`rev:${family}`, 160]))
  for (const family of FAMILY_ORDER.slice(2)) {
    const map = layout(960, authors, { heights, families: FAMILY_ORDER, trace: { role: 'coding', family, fallback: true } })
    const basins = Object.values(map.basins).filter((b) => basinFamily(b.id))
    expect(basins).toHaveLength(TABLE_ORDER.length + FAMILY_ORDER.length - 2)
    for (const b of basins) {
      expect(map.captions[b.id].y + 160).toBeLessThanOrEqual(map.height)
      for (const other of basins) {
        if (b.y === other.y && b.x0 < other.x0) expect(other.x0 - b.x1).toBeGreaterThan(b.r + other.r + 10)
      }
    }
    const target = map.basins[map.reviews.coding!]
    expect(basinFamily(target.id)).toBe(family)
    expect(target.y).toBe(Math.min(...basins.map((b) => b.y)))
  }
})

test('the intersection check includes vertices and ignores a shared rail', () => {
  expect(reviewCrossings({ a: [[0, 0], [1, 1], [2, 2]], b: [[2, 0], [1, 1], [0, 2]] })).toEqual(['a × b'])
  expect(reviewCrossings({ a: [[2, 0], [2, 3]], b: [[0, 1], [2, 1], [2, 3]] })).toEqual([])
})
