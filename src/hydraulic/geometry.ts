import type { AuthorRoleId, Effort, Family, OrchestrationPlan, SimulationResult } from '../types'
import { ORCHESTRATOR_NODE, delegationEdge, fallbackEdge, fallbackNode, fallbackReviewEdge, reviewEdge, workNode } from '../graph'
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

// --------------------------------------------------------------- river table

/**
 * Specialists from left to right. Every role keeps its place on the table whatever model
 * it runs, so a setting changes the dye and never the map.
 */
export const TABLE_ORDER: AuthorRoleId[] = ['design', 'coding', 'complex', 'architecture', 'writing', 'research', 'mechanical']
/** Below this table width, the two tiers become one river that runs down the left edge. */
export const WIDE = 960

const EFFORT_LENGTH: Record<Effort, number> = { low: 12, medium: 34, high: 58, max: 84 }
/** Until a caption has been measured. */
const GUESS = 96

/** A plate across a canal of half-width `r`. Open, it waits in its slot on the `side` of the canal that is free. */
export type Gate = { x: number; y: number; r: number; side: 'right' | 'down' | 'up' }
/** How far the plate and its handle reach past the axis of the canal when the gate is open. */
export const gateReach = (r: number): number => 3 * r + 17

export type Caption = { x: number; y: number; width: number; align?: 'right' | 'center' }
export type Trace = {
  role: AuthorRoleId
  /** Who really wrote the work. Missing when nobody could. */
  family?: Family | undefined
  fallback: boolean
}
export type TableInput = {
  width: number
  height: number
  /** Distinct families, including those that only write as a backup. */
  families: Family[]
  authorOf: (role: AuthorRoleId) => Family | undefined
  effortOf: (role: AuthorRoleId) => Effort | undefined
  /** Whether the role shows its backup loop. */
  backup: (role: AuthorRoleId) => boolean
  /** Measured caption heights by basin ID, so that text never meets a canal. */
  heights: Record<string, number>
  trace?: Trace | undefined
}
export type TableGeometry = {
  wide: boolean
  width: number
  height: number
  k: number
  shapes: Shape[]
  basins: Record<string, Basin>
  captions: Record<string, Caption>
  gates: Record<AuthorRoleId, Gate>
  /** Basin reached by each role, including any simulated diversion. */
  reviews: Partial<Record<AuthorRoleId, string>>
  /** Canonical connections, by graph edge ID. */
  edges: Record<string, Point[]>
  /** The last stretch of a delegation, where the dye turns into the author's. */
  feeds: Record<AuthorRoleId, Point[]>
  /** What stays wet when the gate shuts. */
  upstream: Record<AuthorRoleId, Point[]>
  /** The main channel that the narrow table shares between roles. */
  trunk?: Point[]
  radius: { canal: number; bypass: number }
}

export const reviewBasin = (family: Family): string => `rev:${family}`
/** Repeated basins keep the family prefix, for example `rev:openai:2`. */
export const basinFamily = (id: string): Family | undefined => (id.startsWith('rev:') ? (id.split(':')[1] as Family) : undefined)

/** The graph has one reviewer per role. Neighboring authors can share a basin. */
export function viewId(nodeId: string, map: TableGeometry): string {
  if (!nodeId.startsWith('reviewer:')) return nodeId
  return map.reviews[nodeId.slice('reviewer:'.length) as AuthorRoleId] ?? nodeId
}

export function tableFamilies(plan: OrchestrationPlan, run?: SimulationResult): Family[] {
  const families = new Set(plan.review.map((r) => r.authorFamily))
  // Sensitive input may call a writer that the plan does not list.
  if (run?.author) families.add(run.author.family)
  return [...families]
}

type Group = { id: string; family: Family; roles: AuthorRoleId[] }
function reviewGroups({ authorOf, families }: TableInput): Group[] {
  const groups: Group[] = []
  const seen = new Set<Family>()
  TABLE_ORDER.forEach((role, i) => {
    const family = authorOf(role)
    if (!family) return
    const last = groups.at(-1)
    if (last?.family === family && last.roles.at(-1) === TABLE_ORDER[i - 1]) last.roles.push(role)
    else {
      const id = reviewBasin(family)
      groups.push({ id: seen.has(family) ? `${id}:${i}` : id, family, roles: [role] })
      seen.add(family)
    }
  })
  // Direct work and backup-only families may have no specialist.
  for (const family of families) if (!seen.has(family)) groups.push({ id: reviewBasin(family), family, roles: [] })
  return groups
}

const centerX = (b: Basin) => (b.x0 + b.x1) / 2
function nearestReview(g: TableGeometry, family: Family, outlet: number) {
  const distance = (b: Basin) => Math.abs((g.wide ? centerX(b) : b.y) - outlet)
  return Object.values(g.basins).filter((b) => basinFamily(b.id) === family).sort((a, b) => distance(a) - distance(b))[0]
}

// A basin with its focus ring is 106px wide. Leave a gap and enough room for the name.
const reviewColumns = (width: number, count: number) => Math.max(1, Math.min(count, Math.floor(width / 120)))

export type CaptionWidths = { role: number; orchestrator: number; reviewer: number; direct: number; lane?: number }
/** Known before measuring: they only depend on the table width and on the number of basins. */
export function captionWidths(width: number, basins: number): CaptionWidths {
  if (width < WIDE) return { role: width - 190, orchestrator: width - 130, reviewer: Math.min(230, width - 180), direct: width - 190 }
  const lane = (width - 104) / 7
  const cell = width / reviewColumns(width, basins)
  return {
    lane,
    role: Math.floor(lane - 27),
    orchestrator: Math.min(250, Math.floor(width * 0.24)),
    direct: 90,
    reviewer: Math.floor(basins <= 4 ? Math.min(210, cell - 118, cell / 2 + Math.min(100, cell / 2 - 60) - 74) : cell - 16),
  }
}

/** Left end of the Direct work inscription on the wide table. Panels stop before it. */
export const directEdge = (width: number): number => 90 + ((width - 104) / 7) * 3 - 4 - 174 - 90

export function layoutTable(input: TableInput): TableGeometry {
  const groups = reviewGroups(input)
  const map = (input.width < WIDE ? layoutTall : layoutWide)(input, captionWidths(input.width, groups.length), groups)
  const direct = input.authorOf('orchestrator')
  if (direct) map.reviews.orchestrator ??= reviewBasin(direct)
  return map
}

function carving(width: number, wide: boolean, radius: TableGeometry['radius']) {
  const g: TableGeometry = {
    wide,
    width,
    height: 0,
    k: wide ? 1 : 0.8,
    shapes: [],
    basins: {},
    captions: {},
    gates: {} as TableGeometry['gates'],
    edges: {},
    reviews: {},
    feeds: {} as TableGeometry['feeds'],
    upstream: {} as TableGeometry['upstream'],
    radius,
  }
  const basin = (id: string, x: number, y: number, r: number, length = 0) => {
    const b: Basin = { kind: 'basin', id, x0: x, x1: x + length, y, r }
    g.basins[id] = b
    g.shapes.push(b)
  }
  /** `carved` differs from the connection where several of them share a channel. */
  const canal = (id: string, pts: Point[], { r = radius.canal, solo = false, carved = pts } = {}) => {
    g.edges[id] = pts
    g.shapes.push({ kind: 'canal', id, pts: carved, r, ...(solo ? { solo } : {}) })
  }
  /** Carves the slot too. It stays dry: water only fills what is poured. */
  const gate = (role: AuthorRoleId, x: number, y: number, side: Gate['side'], r = radius.canal) => {
    g.gates[role] = { x, y, r, side }
    const along = (n: number): Point => (side === 'right' ? [x + n, y] : [x, side === 'down' ? y + n : y - n])
    g.shapes.push({ kind: 'canal', id: 'slot:' + role, pts: [along(-r - 4), along(gateReach(r) - 6)], r: 2.2, solo: true })
  }
  return { g, basin, canal, gate }
}

function layoutWide({ width, height, authorOf, effortOf, backup, heights, trace }: TableInput, widths: CaptionWidths, groups: Group[]): TableGeometry {
  const { g, basin, canal, gate } = carving(width, true, { canal: 6.5, bypass: 4.6 })
  const lane = widths.lane!
  const xOf = (i: number) => 90 + lane * i
  const cx = xOf(3) - 4
  const columns = reviewColumns(width, groups.length)
  const beside = groups.length <= 4
  const tallest = (ids: string[]) => Math.max(0, ...ids.map((id) => heights[id] ?? GUESS))
  const upper = tallest(TABLE_ORDER.filter((_, i) => i % 2 === 0).map(workNode))
  const lower = tallest(TABLE_ORDER.filter((_, i) => i % 2 === 1).map(workNode))
  const reviewHeight = ({ id, family }: Group) => heights[id] ?? heights[reviewBasin(family)] ?? GUESS
  const review = Math.max(0, ...groups.map(reviewHeight))

  // The least height the text needs, from top to bottom. The open bands share what is left.
  const top = 44
  const drop = Math.max(0, (heights[ORCHESTRATOR_NODE] ?? 60) - 60)
  // Captions beside a basin are centered on it until they would reach the canals that join above.
  const rise = (tall: number) => Math.min(50, tall / 2)
  // Seven specialist groups always fit. Only unconnected basins may wrap.
  const rowHeight = 42 + review + 34
  const foot = beside ? Math.max(30, review - rise(review)) + 8 : 42 + review + (groups.length > columns ? rowHeight : 0)
  const need = top + 10 + drop + 74 + 58 + 27 + upper + 58 + 27 + lower + 10 + 74 + 46 + foot
  const spare = Math.max(0, height - need)
  const upperY = top + 10 + drop + 74 + 58 + spare * 0.3
  const lowerY = upperY + 27 + upper + 58 + spare * 0.3
  const bendY = lowerY + 27 + lower + 10 + spare * 0.1
  const reviewY = bendY + 120 + spare * 0.3
  const mouth = reviewY - 46
  const yOf = (i: number) => (i % 2 ? lowerY : upperY)

  basin(ORCHESTRATOR_NODE, cx - 34, top, 25, 68)
  g.captions[ORCHESTRATOR_NODE] = { x: cx + 74, y: top - 32, width: widths.orchestrator }

  // A backup that starts writing needs an inlet on the first row.
  const active = groups.findIndex((group) => group.family === trace?.family)
  if (active >= columns) groups.splice(columns - 1, 0, ...groups.splice(active, 1))
  const cell = width / columns
  groups.forEach((group, j) => {
    const { id } = group
    const y = j < columns ? reviewY : reviewY + rowHeight
    const x = cell * (j % columns + 0.5) - (beside ? Math.min(100, cell / 2 - 60) : 0)
    basin(id, x - 26, y, 22, 52)
    g.captions[id] = beside
      ? { x: x + 62, y: y - rise(reviewHeight(group)), width: widths.reviewer }
      : { x: x - widths.reviewer / 2, y: y + 32, width: widths.reviewer, align: 'center' }
  })
  const drain = (x: number, target: number): Command[] => [
    ['L', x, bendY],
    ['C', x, bendY + (mouth - bendY) * 0.62, target, mouth - (mouth - bendY) * 0.62, target, mouth],
    ['L', target, reviewY - 6],
  ]

  // Direct work: a spillway on the free side of the orchestrator, with its own gate and backup.
  const direct = 'orchestrator'
  const dx = cx - 152
  basin(workNode(direct), dx, top, 12, 10)
  const feed: Point[] = [[cx - 34, top], [cx - 142, top]]
  canal(delegationEdge(direct), feed, { r: 5 })
  g.feeds[direct] = feed
  // Water stops against the plate, not under it.
  g.upstream[direct] = [[cx - 34, top], [cx - 78, top]]
  gate(direct, cx - 88, top, 'down', 5)
  const label = heights[workNode(direct)] ?? 18
  const labelY = Math.max(0, Math.min(top - 9, top + 12 - label))
  g.captions[workNode(direct)] = {
    x: dx - 22 - widths.direct,
    y: labelY,
    width: widths.direct,
    align: 'right',
  }
  if (backup(direct)) {
    canal(
      fallbackEdge(direct),
      polyline(['M', cx - 70, top], ['C', cx - 72, top - 18, cx - 84, top - 28, cx - 100, top - 28], ['C', cx - 118, top - 28, cx - 126, top - 16, cx - 130, top]),
      { r: 3.4 },
    )
    basin(fallbackNode(direct), cx - 100, top - 28, 8)
  }
  TABLE_ORDER.forEach((role, i) => {
    const [x, y] = [xOf(i), yOf(i)]
    const source = cx + (i - 3) * 9
    const start = top + 10 + drop
    const end = upperY - 58
    const reach = end - start
    const above: Point[] = polyline(
      ['M', source, top + 8],
      ['L', source, start],
      ['C', source, start + reach * 0.95, x, end - reach * 0.72, x, end],
      ['L', x, y - 50],
    )
    const work: Point[] = [...above, [x, y]]
    canal(delegationEdge(role), work)
    g.feeds[role] = work
    g.upstream[role] = [...above, [x, y - 44]]
    basin(workNode(role), x, y, 20, Math.min(EFFORT_LENGTH[effortOf(role) ?? 'low'], lane - 100))
    gate(role, x, y - 33, 'right')
    g.captions[workNode(role)] = { x: x + 15, y: y + 27, width: widths.role }
    if (!backup(role)) return
    canal(
      fallbackEdge(role),
      polyline(['M', x, y - 50], ['C', x, y - 34, x - 40, y - 42, x - 40, y - 8], ['L', x - 40, y + 8], ['C', x - 40, y + 52, x, y + 40, x, y + 76]),
      { r: g.radius.bypass },
    )
    basin(fallbackNode(role), x - 40, y, 12)
  })
  // All bends use the same vertical profile. Preserving inlet order at the mouths
  // therefore preserves it everywhere in between, even for seven separate basins.
  const sourceX = trace && trace.role !== direct ? g.gates[trace.role].x : 16
  const goal = trace?.family && (trace.role === direct || trace.family !== authorOf(trace.role))
    ? nearestReview(g, trace.family, sourceX)
    : undefined
  let divertedX = 0
  for (const { id, roles } of groups) {
    const center = centerX(g.basins[id])
    const inlets = [...roles]
    if (goal?.id === id && trace) {
      inlets.push(trace.role)
      inlets.sort((a, b) => TABLE_ORDER.indexOf(a) - TABLE_ORDER.indexOf(b))
    }
    inlets.forEach((role, n) => {
      const target = center + (n - (inlets.length - 1) / 2) * Math.min(11, 60 / inlets.length)
      if (goal?.id === id && role === trace?.role) {
        divertedX = target
        return
      }
      const i = TABLE_ORDER.indexOf(role)
      const x = xOf(i)
      g.reviews[role] = id
      // Stop only dry outlets that would cut across the simulated route.
      const cut = goal && (x - sourceX) * (center - centerX(goal)) < 0
      const start: Point = [x, yOf(i)]
      canal(reviewEdge(role), cut ? [start, [x, bendY]] : polyline(['M', ...start], ...drain(x, target)))
    })
  }
  if (trace && goal) {
    g.reviews[trace.role] = goal.id
    if (trace.role === direct) {
      // Pass below the inscription, which grows during a run, then down the free left edge.
      const from = trace.fallback ? cx - 130 : dx
      const y = Math.max(top + 24, labelY + label + 10)
      canal(
        trace.fallback ? fallbackReviewEdge(direct) : reviewEdge(direct),
        polyline(['M', from, top], ['C', from, y, from - 8, y, from - 30, y], ['L', 44, y], ['C', 20, y, 16, y + 8, 16, y + 30], ...drain(sourceX, divertedX)),
        { r: 4.6 },
      )
    } else {
      const from = yOf(TABLE_ORDER.indexOf(trace.role)) + 76
      canal(fallbackReviewEdge(trace.role), polyline(['M', sourceX, from], ...drain(sourceX, divertedX)))
    }
  } else if (trace?.fallback && trace.family && trace.role !== direct) {
    const from: Point = [sourceX, yOf(TABLE_ORDER.indexOf(trace.role)) + 76]
    g.edges[fallbackReviewEdge(trace.role)] = [from, ...g.edges[reviewEdge(trace.role)].slice(1)]
  }
  g.height = Math.ceil(Math.max(height, reviewY + foot))
  return g
}

function layoutTall({ width, authorOf, effortOf, backup, heights, trace }: TableInput, widths: CaptionWidths, groups: Group[]): TableGeometry {
  const { g, basin, canal, gate } = carving(width, false, { canal: 5.6, bypass: 3.8 })
  const [trunkX, workX, railX] = [30, 84, width - 24]
  const top = 38
  const heightOf = (id: string) => heights[id] ?? GUESS
  basin(ORCHESTRATOR_NODE, 38, top, 21, 34)
  g.captions[ORCHESTRATOR_NODE] = { x: 114, y: top - 26, width: widths.orchestrator }
  let y = top + Math.max(62, heightOf(ORCHESTRATOR_NODE) - 26 + 40)
  let last = y

  const drains = {} as Record<AuthorRoleId, number>
  const reviewer = (family: Family, id = reviewBasin(family)) => {
    const tall = heights[id] ?? heights[reviewBasin(family)] ?? GUESS
    const at = y + tall / 2
    basin(id, railX - 46, at, 19, 30)
    g.captions[id] = { x: railX - 79 - widths.reviewer, y, width: widths.reviewer, align: 'right' }
    y += tall + 46
    return at
  }
  const row = (role: AuthorRoleId) => {
    const direct = role === 'orchestrator'
    const id = workNode(role)
    const at = y
    const drop = direct ? Math.max(66, heightOf(id) + 6) : Math.max(76, heightOf(id) - 10)
    basin(id, workX - 2, at, 16, 8 + EFFORT_LENGTH[effortOf(role) ?? 'low'] * 0.52)
    gate(role, workX - 33, at, 'up')
    g.captions[id] = { x: 152, y: at - (direct ? 10 : 28), width: widths.role }
    const branch = polyline(['M', trunkX, at - 30], ['L', trunkX, at - 26], ['C', trunkX, at - 4, trunkX + 12, at, trunkX + 28, at], ['L', workX, at])
    canal(delegationEdge(role), [[trunkX, top + 6], ...branch], { carved: branch })
    g.feeds[role] = branch
    g.upstream[role] = [[trunkX, top + 6], ...branch.slice(0, 16)]
    if (backup(role)) {
      const joins = !direct || trace?.role === role
      canal(
        fallbackEdge(role),
        polyline(
          ['M', trunkX, at - 26],
          ['L', trunkX, at + 18],
          ['C', trunkX, at + 42, trunkX + 12, at + 42, trunkX + 31, at + 42],
          ...(joins ? ([['C', trunkX + 44, at + drop, trunkX + 50, at + drop, workX + 30, at + drop]] as Command[]) : []),
        ),
        { r: g.radius.bypass },
      )
      basin(fallbackNode(role), trunkX + 31, at + 42, 10)
    }
    drains[role] = at + drop
    last = at
    y = at + drop + (direct ? 44 : 50)
  }

  row('orchestrator')
  for (const lastRole of TABLE_ORDER) {
    row(lastRole)
    const group = groups.find((group) => group.roles.at(-1) === lastRole)
    if (!group) continue
    const { id, family, roles } = group
    y = drains[lastRole] + 20
    const at = reviewer(family, id)
    // A replacement leaving this group has to pass through its shared rail.
    const exit = trace?.fallback && trace.family && trace.family !== family && roles.includes(trace.role) ? drains[trace.role] : Infinity
    for (const role of roles) {
      g.reviews[role] = id
      const [from, down] = [g.gates[role].y, drains[role]]
      const cut = down < exit && exit < at
      const along = polyline(
        ['M', workX + 30, down],
        ['L', railX - 14, down],
        ['C', railX - 2, down, railX, down + 2, railX, down + 14],
        ['L', railX, (cut ? exit : at) - 14],
        ...(cut ? [] : [['C', railX, at, railX - 8, at, railX - 18, at] as Command]),
      )
      canal(reviewEdge(role), [...polyline(['M', workX + 16, from], ['L', workX + 16, down - 14], ['C', workX + 16, down, workX + 20, down, workX + 30, down]), ...along])
      if (trace?.fallback && trace.role === role && trace.family === family) g.edges[fallbackReviewEdge(role)] = along
    }
  }
  for (const { family, roles } of groups) if (!roles.length) reviewer(family)

  // Work that leaves its group takes the outer edge to its basin.
  if (trace?.family && (trace.role === 'orchestrator' || (trace.fallback && trace.family !== authorOf(trace.role)))) {
    const goal = nearestReview(g, trace.family, drains[trace.role])
    if (goal) {
      g.reviews[trace.role] = goal.id
      const [down, edge] = [drains[trace.role], width - 10]
      const turn = goal.y < down ? -12 : 12
      const start: Command[] = trace.fallback
        ? [['M', workX + 30, down]]
        : [['M', workX + 8, g.gates[trace.role].y], ['L', workX + 8, down - 14], ['C', workX + 8, down, workX + 12, down, workX + 24, down]]
      canal(
        trace.fallback ? fallbackReviewEdge(trace.role) : reviewEdge(trace.role),
        polyline(...start, ['L', edge - 12, down], ['C', edge, down, edge, down, edge, down + turn], ['L', edge, goal.y - turn], ['C', edge, goal.y, edge - 4, goal.y, goal.x1 + 6, goal.y]),
        { r: g.radius.bypass, solo: true },
      )
    }
  }
  g.trunk = [[trunkX, top + 6], [trunkX, last - 26]]
  g.shapes.push({ kind: 'canal', id: 'trunk', pts: g.trunk, r: g.radius.canal })
  g.height = Math.ceil(y)
  return g
}

/** Where the dye goes. A simulation drains every canal that the traced task does not use. */
export function pourTable(g: TableGeometry, plan: OrchestrationPlan, run?: SimulationResult, index = 0): Ink[] {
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
  const [turn, turned] = g.wide ? [0.22, 0.72] : [0.35, 0.9]

  if (!run) {
    const host = plan.assignments.find((a) => a.role === 'orchestrator')?.primary.family
    const reviewerOf = (family: Family) => plan.review.find((r) => r.authorFamily === family)?.reviewers[0]?.family
    for (const { role, primary } of plan.assignments) flow(reviewEdge(role), g.edges[reviewEdge(role)], between(primary.family, reviewerOf(primary.family), 0.8, 1))
    if (host && g.trunk) flow('trunk', g.trunk, between(host, host, 0.5, 1))
    for (const { role, primary, fallbacks } of plan.assignments) {
      if (host) flow(delegationEdge(role), g.feeds[role], between(host, primary.family, turn, turned))
      pool(workNode(role), primary.family)
      pool(fallbackNode(role), fallbacks[0]?.route.family)
    }
    for (const id of Object.keys(g.basins)) {
      const family = basinFamily(id)
      if (family) pool(id, reviewerOf(family))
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
        flow(fallbackEdge(role), g.edges[fallbackEdge(role)], between(host, author, 0.1, 0.36), g.radius.bypass, 0)
        pool(fallbackNode(role), author, 0.4)
      } else {
        // The narrow table fills its shared trunk first, up to this branch.
        if (g.trunk) flow(`upstream:${role}`, g.upstream[role], between(host, host, 0.5, 0.9), g.radius.canal, 0)
        flow(delegationEdge(role), g.feeds[role], between(host, author, turn, turned), g.radius.canal, g.trunk ? 0.6 : 0)
        pool(workNode(role), author, 0.7)
      }
    } else if (step.kind === 'review' && author) {
      const id = run.usedFallback ? fallbackReviewEdge(role) : reviewEdge(role)
      flow(id, g.edges[id], between(author, step.route?.family, 0.8, 1), g.radius.canal, 0)
      pool(g.reviews[role]!, step.route?.family, 0.7)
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
    shapes: [
      { kind: 'canal', id: 'outlet', pts: [[-40, y], [width + 40, y]], r },
      { kind: 'canal', id: 'slot', pts: [[gateX, y - 2 * r - 6], [gateX, y + 2 * r + 6]], r: 3, solo: true },
    ],
    inks: [{ kind: 'strata', id: `outlet:${open}`, x0: -40, x1: open ? width + 40 : gateX, y, r, colors: colors.length ? colors : [CLEAR] }],
  }
}
