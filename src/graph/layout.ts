import { ROLE_BY_ID } from '../catalog/index.ts'
import { effortOn } from '../engine/index.ts'
import type {
  AuthorRoleId,
  GraphColumn,
  GraphEdge,
  GraphLayout,
  GraphNode,
  GraphNodeState,
  OrchestrationPlan,
  ReviewMatrixEntry,
  SimulationResult,
} from '../types.ts'
import {
  ORCHESTRATOR_NODE,
  delegationEdge,
  fallbackEdge,
  fallbackNode,
  fallbackReviewEdge,
  reviewEdge,
  reviewerNode,
  workNode,
} from './ids.ts'

export const CANVAS_WIDTH = 960
export const LANE_HEIGHT = 72
export const NODE_HEIGHT = 56
export const CORNER_RADIUS = 8

export const LANE_ORDER: AuthorRoleId[] = [
  'research',
  'coding',
  'complex',
  'orchestrator',
  'architecture',
  'design',
  'writing',
  'mechanical',
]

const ORCHESTRATION = { id: 'orchestration', label: 'Orchestration', x: 20, width: 184 } as const
const SPECIALISTS = { id: 'specialists', label: 'Specialists', x: 252, width: 216 } as const
const REVIEW = { id: 'review', label: 'Independent review', x: 500, width: 216 } as const
const FALLBACKS = { id: 'fallbacks', label: 'Fallbacks', x: 748, width: 192 } as const
export const GRAPH_COLUMNS: GraphColumn[] = [ORCHESTRATION, SPECIALISTS, REVIEW, FALLBACKS]

/** Nodes sit 4px into the lane, which leaves 16px between two nodes. */
const NODE_TOP = 4
const CENTER = NODE_TOP + NODE_HEIGHT / 2
/** Middle of the gap below the node: the lane's lower clearance. */
const BYPASS = NODE_TOP + NODE_HEIGHT + 8
/** Keeps fallback connectors off the review line, which uses the center. */
const PORT_OFFSET = 12

const right = (column: { x: number; width: number }): number => column.x + column.width
const middle = (a: { x: number; width: number }, b: { x: number }): number => (right(a) + b.x) / 2

export type Point = [x: number, y: number]

/** Orthogonal polyline with rounded corners, as SVG path data. */
export function roundedPath(points: Point[], radius = CORNER_RADIUS): string {
  const route = points.filter((p, i) => i === 0 || p[0] !== points[i - 1]![0] || p[1] !== points[i - 1]![1])
  const [start, ...rest] = route
  if (!start) return ''
  let path = `M ${start[0]} ${start[1]}`
  rest.forEach((point, i) => {
    const previous = route[i]!
    const next = rest[i + 1]
    const isCorner = next && (previous[0] === point[0]) !== (point[0] === next[0])
    if (!isCorner) {
      path += ` L ${point[0]} ${point[1]}`
      return
    }
    const r = Math.min(radius, distance(previous, point) / 2, distance(point, next) / 2)
    const [enter, leave] = [toward(point, previous, r), toward(point, next, r)]
    path += ` L ${enter[0]} ${enter[1]} Q ${point[0]} ${point[1]} ${leave[0]} ${leave[1]}`
  })
  return path
}

const distance = (a: Point, b: Point): number => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1])
const toward = (from: Point, to: Point, by: number): Point => [
  from[0] + Math.sign(to[0] - from[0]) * by,
  from[1] + Math.sign(to[1] - from[1]) * by,
]

const REVIEW_STATE: Record<ReviewMatrixEntry['status'], GraphNodeState> = {
  independent: 'assigned',
  'same-family': 'same-family',
  blocked: 'blocked',
  none: 'none',
}

/**
 * Deterministic geometry for the schematic. With a simulation, its lane shows the
 * routes that actually ran, and `active` marks the path.
 */
export function layoutGraph(plan: OrchestrationPlan, simulation?: SimulationResult): GraphLayout {
  const activeNodes = new Set(simulation?.steps.map((s) => s.nodeId))
  const activeEdges = new Set(simulation?.steps.map((s) => s.edgeId))
  const orchestratorY = LANE_ORDER.indexOf('orchestrator') * LANE_HEIGHT + CENTER
  const nodes: GraphNode[] = []
  const edges: GraphEdge[] = []

  LANE_ORDER.forEach((role, lane) => {
    const top = lane * LANE_HEIGHT
    const center = top + CENTER
    const assignment = plan.assignments.find((a) => a.role === role)
    const entryFor = (family: string | undefined) => plan.review.find((r) => r.authorFamily === family)
    const simulated = simulation?.classification.role === role ? simulation : undefined

    const node = (n: Pick<GraphNode, 'id' | 'kind' | 'state'> & Partial<GraphNode>, column: GraphColumn): GraphNode => ({
      column: column.id,
      role,
      lane,
      x: column.x,
      y: top + NODE_TOP,
      width: column.width,
      height: NODE_HEIGHT,
      route: null,
      effort: null,
      pinned: false,
      extraCount: 0,
      outageOnly: false,
      active: activeNodes.has(n.id),
      ...n,
    })
    const edge = (e: Pick<GraphEdge, 'id' | 'kind' | 'from' | 'to' | 'path'> & Partial<GraphEdge>): GraphEdge => ({
      role,
      visibility: 'default',
      reviewerRouteId: null,
      active: activeEdges.has(e.id),
      ...e,
    })

    const assigned = {
      route: assignment?.primary ?? null,
      effort: assignment?.effort ?? null,
      pinned: assignment?.source === 'pin',
    }
    if (role === 'orchestrator') {
      const running = simulation?.orchestrator ?? assigned.route
      // A replacement may not support the primary's effort.
      const effort = running && running.id !== assigned.route?.id ? effortOn(plan, running, role) : assigned.effort
      nodes.push(
        node({ ...assigned, id: ORCHESTRATOR_NODE, kind: 'orchestrator', state: assignment ? 'assigned' : 'uncovered', route: running, effort }, ORCHESTRATION),
        node({ id: workNode(role), kind: 'junction', state: assignment ? 'direct-work' : 'uncovered' }, SPECIALISTS),
      )
    } else {
      nodes.push(node({ ...assigned, id: workNode(role), kind: 'specialist', state: assignment ? 'assigned' : 'uncovered' }, SPECIALISTS))
    }
    if (!assignment) return

    // Shared trunk: every delegation leaves the orchestrator through the same gutter.
    const trunkX = middle(ORCHESTRATION, SPECIALISTS)
    edges.push(
      edge({
        id: delegationEdge(role),
        kind: 'delegation',
        from: ORCHESTRATOR_NODE,
        to: workNode(role),
        path: roundedPath([
          [right(ORCHESTRATION), orchestratorY],
          [trunkX, orchestratorY],
          [trunkX, center],
          [SPECIALISTS.x, center],
        ]),
      }),
    )

    const review = entryFor(assignment.primary.family)
    // Without a review in this run, the lane keeps showing the planned one.
    const reviewed = simulated?.reviewNeeded ? simulated : undefined
    const reviewer = reviewed ? reviewed.reviewer : (review?.reviewers[0] ?? null)
    const reviewState: GraphNodeState = reviewed
      ? reviewed.independentReview ? 'assigned' : reviewed.reviewer ? 'same-family' : 'blocked'
      : REVIEW_STATE[review?.status ?? 'none']
    nodes.push(node({ id: reviewerNode(role), kind: 'reviewer', state: reviewState, route: reviewer, effort: reviewer ? effortOn(plan, reviewer, 'review') : null }, REVIEW))
    edges.push(
      edge({
        id: reviewEdge(role),
        kind: 'review',
        from: workNode(role),
        to: reviewerNode(role),
        path: roundedPath([[right(SPECIALISTS), center], [REVIEW.x, center]]),
      }),
    )

    const [first] = assignment.fallbacks
    const fallback = simulated?.usedFallback ? simulated.author : (first?.route ?? null)
    nodes.push(
      node(
        {
          id: fallbackNode(role),
          kind: 'fallback',
          state: fallback ? 'assigned' : 'none',
          route: fallback,
          effort: assignment.fallbacks.find((f) => f.route.id === fallback?.id)?.effort ?? (fallback ? effortOn(plan, fallback, role) : null),
          extraCount: Math.max(0, assignment.fallbacks.length - 1),
          outageOnly: fallback?.pool === assignment.primary.pool,
        },
        FALLBACKS,
      ),
    )
    if (!fallback) return

    const [outX, inX] = [middle(SPECIALISTS, REVIEW), middle(REVIEW, FALLBACKS)]
    edges.push(
      edge({
        id: fallbackEdge(role),
        kind: 'fallback',
        from: workNode(role),
        to: fallbackNode(role),
        visibility: 'on-demand',
        // Runs below the reviewer: a fallback replaces the author, it does not follow the review.
        path: roundedPath([
          [right(SPECIALISTS), center + PORT_OFFSET],
          [outX, center + PORT_OFFSET],
          [outX, top + BYPASS],
          [inX, top + BYPASS],
          [inX, center],
          [FALLBACKS.x, center],
        ]),
      }),
      edge({
        id: fallbackReviewEdge(role),
        kind: 'fallback-review',
        from: fallbackNode(role),
        to: reviewerNode(role),
        visibility: 'on-demand',
        reviewerRouteId: (reviewed?.usedFallback ? reviewed.reviewer : entryFor(fallback.family)?.reviewers[0])?.id ?? null,
        path: roundedPath([[FALLBACKS.x, center - PORT_OFFSET], [right(REVIEW), center - PORT_OFFSET]]),
      }),
    )
  })

  return {
    width: CANVAS_WIDTH,
    height: LANE_ORDER.length * LANE_HEIGHT,
    laneHeight: LANE_HEIGHT,
    columns: GRAPH_COLUMNS,
    lanes: LANE_ORDER.map((role, index) => ({ role, index, y: index * LANE_HEIGHT, height: LANE_HEIGHT })),
    nodes,
    edges,
  }
}

export const laneLabel = (role: AuthorRoleId): string => ROLE_BY_ID[role].label
