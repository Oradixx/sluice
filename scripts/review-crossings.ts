import type { Point } from '../src/hydraulic/geometry'

/** Intersect the actual path segments, including crossings exactly on a sampled vertex. */
export function reviewCrossings(paths: Record<string, Point[]>): string[] {
  const side = ([x, y]: Point, [u, v]: Point, [a, b]: Point) => (u - x) * (b - y) - (v - y) * (a - x)
  function cross(p: Point[], q: Point[]) {
    // Authors on the vertical river can join the same rail and share its whole tail.
    const shared = p.at(-1)![0] === q.at(-1)![0] && p.at(-1)![1] === q.at(-1)![1]
    for (let i = 1; i < p.length; i++) {
      const a = p[i - 1], b = p[i]
      for (let j = 1; j < q.length; j++) {
        const c = q[j - 1], d = q[j]
        if (Math.max(a[0], b[0]) < Math.min(c[0], d[0]) || Math.max(c[0], d[0]) < Math.min(a[0], b[0])) continue
        if (Math.max(a[1], b[1]) < Math.min(c[1], d[1]) || Math.max(c[1], d[1]) < Math.min(a[1], b[1])) continue
        const ab = side(a, b, c) * side(a, b, d)
        const cd = side(c, d, a) * side(c, d, b)
        if (shared ? ab < 0 && cd < 0 : ab <= 0 && cd <= 0) return true
      }
    }
    return false
  }
  const found: string[] = []
  const ids = Object.keys(paths)
  ids.forEach((id, i) => {
    for (const other of ids.slice(i + 1)) if (cross(paths[id], paths[other])) found.push(`${id} × ${other}`)
  })
  return found
}
