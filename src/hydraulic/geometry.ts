import type { AuthorRoleId, Effort, Family, OrchestrationPlan, SimulationResult } from '../types'
import { ORCHESTRATOR_NODE, delegationEdge, fallbackEdge, fallbackNode, fallbackReviewEdge, reviewEdge, reviewerNode, workNode } from '../graph'
import { CLEAR, dyeOf } from './dyes'

export type Point = [x: number, y: number]
export type Canal = { kind: 'canal'; id: string; pts: Point[]; r: number; /** Never fuse with canals it crosses. */ solo?: boolean }
export type Basin = { kind: 'basin'; id: string; x0: number; x1: number; y: number; r: number }
export type Shape = Canal | Basin
type Stops = [offset: number, color: string][]
/** Dye poured into a shape. `grow` animates the front, after a delay in seconds. */
export type Ink =
  | { kind: 'canal'; id: string; pts: Point[]; r: number; stops: Stops; grow?: number }
  | { kind: 'basin'; id: string; basin: Basin; color: string; grow?: number }
  /** Several dyes travelling along the same canal, one after the other. */
  | { kind: 'stream'; id: string; runs: Point[][]; dot?: Basin; r: number; colors: string[] }
  /** Several dyes side by side in one wide canal. */
  | { kind: 'strata'; id: string; x0: number; x1: number; y: number; r: number; colors: string[] }
export type Scene = { width: number; height: number; k: number; shapes: Shape[]; inks: Ink[] }

export function pathLength(pts: Point[]): number {
  let length = 0
  for (let i = 1; i < pts.length; i++) length += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])
  return length
}

const curve = (a: Point, b: Point, c: Point, d: Point, n = 22): Point[] =>
  Array.from({ length: n }, (_, i): Point => {
    const t = (i + 1) / n
    const u = 1 - t
    const [p, q, r, s] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t]
    return [p * a[0] + q * b[0] + r * c[0] + s * d[0], p * a[1] + q * b[1] + r * c[1] + s * d[1]]
  })

type Command = ['M' | 'L', number, number] | ['C', number, number, number, number, number, number]
/** SVG-like commands to a polyline, which the canvas, the distance field and the SVG layer all share. */
export function polyline(...commands: Command[]): Point[] {
  const out: Point[] = []
  for (const c of commands) {
    if (c[0] === 'C') out.push(...curve(out.at(-1)!, [c[1], c[2]], [c[3], c[4]], [c[5], c[6]]))
    else out.push([c[1], c[2]])
  }
  return out
}

const round = (n: number) => Math.round(n * 10) / 10
export const svgPath = (pts: Point[]): string => pts.map(([x, y], i) => `${i ? 'L' : 'M'} ${round(x)} ${round(y)}`).join(' ')

// ----------------------------------------------------------------------- map

/**
 * Every role keeps its place on the table whatever model it runs, so a setting changes
 * the dye and never the map. Direct work comes last: it sits beneath the orchestrator.
 */
export const TABLE_ORDER: AuthorRoleId[] = [
  'research',
  'coding',
  'complex',
  'architecture',
  'design',
  'writing',
  'mechanical',
  'orchestrator',
]

const EFFORT_LENGTH: Record<Effort, number> = { low: 0.2, medium: 0.34, high: 0.5, max: 0.66 }
const HEADER = 34
export const MIN_LANE = 74
const MAX_LANE = 104
export const minMapWidth = (fallbacks: boolean) => (fallbacks ? 1000 : 740)

export type Box = { x: number; y: number; width: number; height: number }
export type MapGeometry = {
  width: number
  height: number
  k: number
  shapes: Shape[]
  boxes: Record<string, Box>
  gates: Record<AuthorRoleId, { x: number; y: number; vertical: boolean }>
  /** Canonical connections, by graph edge ID. */
  edges: Record<string, Point[]>
  /** The part of each delegation canal that stays wet when its gate shuts. */
  upstream: Record<AuthorRoleId, Point[]>
  basins: Record<string, Basin>
  headers: { id: string; label: string; x: number; width: number }[]
  radius: { canal: number; bypass: number }
}

export const mapHeight = (laneHeight: number) => HEADER + laneHeight * TABLE_ORDER.length + 6
export const laneFor = (viewportHeight: number) =>
  Math.max(MIN_LANE, Math.min(MAX_LANE, Math.floor((viewportHeight - HEADER - 6) / TABLE_ORDER.length)))

export function layoutMap(
  { width, lane, fallbacks }: { width: number; lane: number; fallbacks: boolean },
  effortOf: (role: AuthorRoleId) => Effort | undefined,
): MapGeometry {
  const f = Math.min(1.3, lane / 75)
  const r = 4.9 * f
  const bypassR = 3.8 * f
  const basinR = 10.6 * f
  const margin = 28
  const fan = fallbacks ? 134 : 160
  const gap = fallbacks ? 40 : 64
  const room = width - margin - 20 - fan - gap - (fallbacks ? gap + 8 : 0)
  const [w1, w2, w3, w4] = (fallbacks ? [0.195, 0.28, 0.255, 0.27] : [0.25, 0.4, 0.35, 0]).map((s) => s * room)
  const x1 = margin
  const x2 = x1 + w1 + fan
  const x3 = x2 + w2 + gap
  const x4 = x3 + w3 + gap + 8

  const shapes: Shape[] = []
  const boxes: MapGeometry['boxes'] = {}
  const basins: MapGeometry['basins'] = {}
  const edges: MapGeometry['edges'] = {}
  const gates = {} as MapGeometry['gates']
  const upstream = {} as MapGeometry['upstream']
  const canal = (id: string, pts: Point[], radius = r) => {
    edges[id] = pts
    shapes.push({ kind: 'canal', id, pts, r: radius })
  }
  const basin = (id: string, x: number, y: number, length: number, radius = basinR) => {
    const b: Basin = { kind: 'basin', id, x0: x + radius, x1: x + radius + length, y, r: radius }
    basins[id] = b
    shapes.push(b)
  }
  const top = (i: number) => HEADER + i * lane
  const water = (i: number) => top(i) + lane * 0.665
  const bypass = (i: number) => top(i) + lane * 0.915
  const box = (id: string, x: number, i: number, w: number) => {
    boxes[id] = { x, y: top(i) - 2, width: w, height: lane * 0.665 + basinR + 5 }
  }

  // The orchestrator faces its fan of specialists and keeps direct work close beneath it.
  const oy = water(4) + 6
  const or = 23 * f
  basin(ORCHESTRATOR_NODE, x1, oy, Math.min(84, w1 * 0.6), or)
  boxes[ORCHESTRATOR_NODE] = { x: x1 - 6, y: oy - or - 63, width: 172, height: 2 * or + 69 }
  const source = basins[ORCHESTRATOR_NODE]

  TABLE_ORDER.forEach((role, i) => {
    const y = water(i)
    const direct = role === 'orchestrator'
    const length = EFFORT_LENGTH[effortOf(role) ?? 'low']
    let split: Point
    if (direct) {
      const x = x1 + 8
      const start = x1 + 34
      const w = w1 + fan - 60
      basin(workNode(role), start, y, Math.min(w1, 200) * length)
      box(workNode(role), start - 2, i, w)
      split = [x, top(i) - 26]
      const gateY = top(i) + 2
      gates[role] = { x, y: gateY, vertical: true }
      upstream[role] = [[x, oy], [x, gateY]]
      canal(delegationEdge(role), polyline(['M', x, oy], ['L', x, y - 20], ['C', x, y - 6, x + 6, y, x + 20, y], ['L', start + basinR, y]))
    } else {
      const spread = (i - 3) * 3.4
      const [sx, sy] = [source.x1, oy + spread]
      const end = x2 - 46
      const reach = end - (source.x1 + or)
      const feed = polyline(
        ['M', sx, sy],
        ['L', source.x1 + or - 4, sy],
        ['C', source.x1 + or + reach * 0.8, sy, end - reach * 0.62, y, end, y],
      )
      split = [end - 2, y]
      gates[role] = { x: x2 - 18, y, vertical: false }
      upstream[role] = [...feed, [x2 - 18, y]]
      basin(workNode(role), x2, y, w2 * length)
      box(workNode(role), x2 - 2, i, w2 + gap - 6)
      canal(delegationEdge(role), [...feed, [x2 + basinR, y]])
    }

    basin(reviewerNode(role), x3, y, w3 * 0.26)
    box(reviewerNode(role), x3 - 2, i, w3 + gap - 6)
    canal(reviewEdge(role), [[basins[workNode(role)].x1, y], [x3 + basinR, y]])

    if (!fallbacks) return
    const by = bypass(i)
    basin(fallbackNode(role), x4, y, w4 * 0.22)
    box(fallbackNode(role), x4 - 2, i, w4 + 14)
    const target = basins[fallbackNode(role)]
    const [bx, bsy] = split
    const leave: Command[] = direct
      ? [['M', bx, bsy], ['C', bx, bsy + 16, bx - 18, bsy + 10, bx - 18, bsy + 34], ['L', bx - 18, by - 18], ['C', bx - 18, by - 4, bx - 12, by, bx + 2, by]]
      : [['M', bx, bsy], ['C', bx + 10, bsy, bx + 6, by, bx + 24, by]]
    canal(
      fallbackEdge(role),
      polyline(...leave, ['L', target.x0 - 12, by], ['C', target.x0 - 2, by, target.x0 + 2, by - 2, target.x0 + 4, y]),
      bypassR,
    )
    canal(fallbackReviewEdge(role), [[target.x0, y], [basins[reviewerNode(role)].x1, y]], bypassR)
  })

  const headers = [
    { id: 'orchestration', label: 'Orchestration', x: x1 - 6, width: w1 },
    { id: 'specialists', label: 'Specialists', x: x2 - 2, width: w2 },
    { id: 'review', label: 'Independent review', x: x3 - 2, width: w3 },
    ...(fallbacks ? [{ id: 'fallbacks', label: 'Fallbacks', x: x4 - 2, width: w4 }] : []),
  ]
  return { width, height: mapHeight(lane), k: Math.min(1, 0.78 * f), shapes, boxes, gates, edges, upstream, basins, headers, radius: { canal: r, bypass: bypassR } }
}

/** Where the dye goes. A simulation drains every canal that the traced task does not use. */
export function pourMap(g: MapGeometry, plan: OrchestrationPlan, run?: SimulationResult, index = 0): Ink[] {
  const inks: Ink[] = []
  const pool = (id: string, family: Family | undefined, grow?: number) => {
    const basin = g.basins[id]
    if (basin && family) inks.push({ kind: 'basin', id, basin, color: dyeOf(family), ...(grow === undefined ? {} : { grow }) })
  }
  const flow = (id: string, pts: Point[] | undefined, stops: Stops, r = g.radius.canal, grow?: number) => {
    if (pts) inks.push({ kind: 'canal', id, pts, r, stops, ...(grow === undefined ? {} : { grow }) })
  }
  const between = (from: Family, to: Family | undefined, start: number, end: number): Stops => {
    const [a, b] = [dyeOf(from), dyeOf(to ?? from)]
    return [[0, a], [start, a], [end, b], [1, b]]
  }

  if (!run) {
    const host = plan.assignments.find((a) => a.role === 'orchestrator')?.primary.family
    for (const a of plan.assignments) {
      const { role } = a
      const author = a.primary.family
      const reviewer = plan.review.find((r) => r.authorFamily === author)?.reviewers[0]?.family
      if (host) flow(delegationEdge(role), g.edges[delegationEdge(role)], between(host, author, 0.3, 0.86))
      flow(reviewEdge(role), g.edges[reviewEdge(role)], between(author, reviewer, 0.6, 0.98))
      pool(workNode(role), author)
      pool(reviewerNode(role), reviewer)
      pool(fallbackNode(role), a.fallbacks[0]?.route.family)
    }
    pool(ORCHESTRATOR_NODE, host)
    return inks
  }

  const host = run.orchestrator?.family
  if (!host) return inks
  const { role } = run.classification
  for (const step of run.steps.slice(0, index + 1)) {
    const author = run.author?.family
    if (step.nodeId === workNode(role) && (step.kind === 'reroute' || step.kind === 'blocked')) {
      flow(`upstream:${role}`, g.upstream[role], between(host, host, 0.5, 0.9), g.radius.canal, 0)
    } else if (step.kind === 'execute' && author) {
      if (run.usedFallback) {
        flow(fallbackEdge(role), g.edges[fallbackEdge(role)], between(host, author, 0.2, 0.7), g.radius.bypass, 0)
        pool(fallbackNode(role), author, 0.8)
      } else {
        flow(delegationEdge(role), g.edges[delegationEdge(role)], between(host, author, 0.3, 0.86), g.radius.canal, 0)
        pool(workNode(role), author, 0.7)
      }
    } else if (step.kind === 'review' && author) {
      const id = run.usedFallback ? fallbackReviewEdge(role) : reviewEdge(role)
      flow(id, g.edges[id], between(author, step.route?.family, 0.5, 0.95), run.usedFallback ? g.radius.bypass : g.radius.canal, 0)
      pool(reviewerNode(role), step.route?.family, 0.6)
    }
  }
  pool(ORCHESTRATOR_NODE, host)
  return inks
}

// ------------------------------------------------------------------ wordmark

/** "sluice", written as one canal that runs off both edges of the table. */
export function layoutWordmark(width: number, height: number, bleed = 0): { shapes: Shape[]; pour: (colors: string[]) => Ink[] } {
  const compact = width < 768
  const s = Math.min((height - 2 * bleed - 34) / 268, (width * (compact ? 0.86 : 0.52)) / 700, 1)
  const x = compact ? width * 0.04 : Math.max(24, width * 0.045)
  const base = height - bleed - 26 * s - 6
  const r = 19 * s
  const place = (pts: Point[]) => pts.map((p): Point => [x + p[0] * s, base + p[1] * s])
  const main = place(
    polyline(
      ['M', -(x + 40) / s, 0], ['L', 20, 0], ['C', 72, 0, 98, -10, 98, -35], ['C', 98, -68, 18, -52, 18, -88],
      ['C', 18, -114, 46, -122, 82, -122], ['C', 150, -122, 200, -178, 200, -220], ['C', 200, -252, 150, -252, 144, -212],
      ['C', 138, -172, 138, -92, 140, -50], ['C', 142, -14, 156, 0, 184, 0], ['C', 214, 0, 236, -50, 240, -120],
      ['C', 238, -60, 232, 0, 282, 0], ['C', 326, 0, 332, -60, 332, -120], ['C', 332, -60, 332, 0, 366, 0],
      ['C', 398, 0, 412, -60, 414, -120], ['C', 414, -60, 412, 0, 446, 0], ['C', 468, 0, 478, -20, 484, -44],
    ),
  )
  const tail = place(
    polyline(
      ['M', 566, -104], ['C', 548, -124, 484, -134, 484, -62], ['C', 484, -4, 540, 0, 566, 0], ['C', 610, 0, 694, -44, 694, -86],
      ['C', 694, -114, 674, -122, 652, -122], ['C', 614, -122, 604, -88, 604, -60], ['C', 604, -20, 630, 0, 668, 0],
      ['L', (width + 60 - x) / s, 0],
    ),
  )
  // Dye starts past the tip of the "c", which would otherwise stay dry.
  const dyed: Point[] = [[tail[0][0] + r * 0.8, tail[0][1] + r * 0.9], ...tail]
  const dot: Basin = { kind: 'basin', id: 'dot', x0: x + 414 * s, x1: x + 414 * s, y: base - 172 * s, r: r * 1.05 }
  return {
    shapes: [{ kind: 'canal', id: 'word', pts: main, r }, { kind: 'canal', id: 'tail', pts: tail, r }, dot],
    pour: (colors) => [{ kind: 'stream', id: 'stream', runs: [main, dyed], dot, r, colors: colors.length ? colors : [CLEAR] }],
  }
}

// -------------------------------------------------------------------- outlet

export function layoutOutlet(width: number, height: number, r: number, gateX: number, colors: string[], open: boolean): Scene {
  const y = height / 2
  return {
    width,
    height,
    k: 1,
    shapes: [{ kind: 'canal', id: 'outlet', pts: [[-40, y], [width + 40, y]], r }],
    inks: [{ kind: 'strata', id: `outlet:${open}`, x0: -40, x1: open ? width + 40 : gateX, y, r, colors: colors.length ? colors : [CLEAR] }],
  }
}

// --------------------------------------------------------------- supply rail

export type RailLane = { role: AuthorRoleId; y: number; family?: Family | undefined; wet: boolean }

/** The vertical channel that feeds the role list. */
export function layoutRail(width: number, height: number, lanes: RailLane[], host: Family | undefined): Scene {
  const x = 17
  const shapes: Shape[] = []
  const inks: Ink[] = []
  const last = lanes.at(-1)
  if (last) {
    const trunk: Point[] = [[x, -20], [x, last.y - 16]]
    shapes.push({ kind: 'canal', id: 'trunk', pts: trunk, r: 4.6 })
    if (host && lanes.some((l) => l.wet)) inks.push({ kind: 'canal', id: 'trunk', pts: trunk, r: 4.6, stops: [[0, dyeOf(host)], [1, dyeOf(host)]] })
  }
  for (const { role, y, family, wet } of lanes) {
    const pts = polyline(['M', x, y - 18], ['C', x, y - 4, x + 3, y, x + 14, y], ['L', width - 12, y])
    const basin: Basin = { kind: 'basin', id: role, x0: width - 13, x1: width - 13, y, r: 8 }
    shapes.push({ kind: 'canal', id: `branch:${role}`, pts, r: 4 }, basin)
    if (!host || !family || !wet) continue
    inks.push({ kind: 'canal', id: `branch:${role}`, pts, r: 4, stops: [[0, dyeOf(host)], [0.3, dyeOf(host)], [1, dyeOf(family)]] })
    inks.push({ kind: 'basin', id: role, basin, color: dyeOf(family) })
  }
  return { width, height, k: 0.72, shapes, inks }
}
