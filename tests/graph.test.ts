import { describe, expect, it } from 'vitest'
import { MODEL_BY_ID } from '../src/catalog/index.ts'
import { optimize } from '../src/engine/index.ts'
import { LANE_ORDER, layoutGraph, roundedPath } from '../src/graph/index.ts'
import { SAMPLE_TASKS, simulate } from '../src/simulator/index.ts'
import { EXAMPLES, select } from './helpers.ts'

const plan = optimize(select())
const graph = layoutGraph(plan)

describe('layout', () => {
  it('matches the design contract', () => {
    expect([graph.width, graph.height, graph.laneHeight]).toEqual([960, 576, 72])
    expect(graph.columns.map((c) => [c.x, c.width])).toEqual([[20, 184], [252, 216], [500, 216], [748, 192]])
    expect(LANE_ORDER).toEqual(['research', 'coding', 'complex', 'orchestrator', 'architecture', 'design', 'writing', 'mechanical'])
    expect(graph.nodes.every((n) => n.height === 56)).toBe(true)
  })

  it('places every node in its lane, with no overlap', () => {
    for (const n of graph.nodes) {
      expect(n.y).toBeGreaterThanOrEqual(n.lane * 72)
      expect(n.y + n.height).toBeLessThanOrEqual((n.lane + 1) * 72)
    }
    expect(new Set(graph.nodes.map((n) => `${n.column}/${n.lane}`)).size).toBe(graph.nodes.length)
    expect(graph.nodes.filter((n) => n.column === 'orchestration').map((n) => n.lane)).toEqual([3])
    expect(graph.nodes.find((n) => n.kind === 'junction')).toMatchObject({ lane: 3, column: 'specialists' })
  })

  it('connects existing nodes with orthogonal paths', () => {
    const ids = new Set(graph.nodes.map((n) => n.id))
    expect(new Set([...ids, ...graph.edges.map((e) => e.id)]).size).toBeGreaterThan(ids.size)
    for (const e of graph.edges) {
      expect(ids.has(e.from) && ids.has(e.to)).toBe(true)
      expect(e.path).toMatch(/^M [\d. ]+( L [\d. ]+| Q [\d. ]+)+$/)
      // Straight segments stay horizontal or vertical.
      let [x, y] = [NaN, NaN]
      for (const [, op, args] of e.path.matchAll(/([MLQ]) ([\d. ]+)/g)) {
        const n = args!.trim().split(' ').map(Number)
        const [nx, ny] = n.slice(-2) as [number, number]
        if (op === 'L') expect(nx === x || ny === y).toBe(true)
        ;[x, y] = [nx, ny]
      }
    }
    expect(graph.edges.filter((e) => e.kind === 'delegation')).toHaveLength(8)
  })

  it('hides fallback edges by default and runs them below the reviewer', () => {
    const [bypass] = graph.edges.filter((e) => e.id === 'fallback:research')
    expect(bypass!.visibility).toBe('on-demand')
    expect(bypass!.path).toContain('68')
    expect(graph.edges.find((e) => e.kind === 'fallback-review')!.reviewerRouteId).toBeTruthy()
  })

  it('rounds corners by 8px, or less when a segment is short', () => {
    expect(roundedPath([[0, 0], [20, 0], [20, 40]])).toBe('M 0 0 L 12 0 Q 20 0 20 8 L 20 40')
    expect(roundedPath([[0, 0], [8, 0], [8, 8]])).toBe('M 0 0 L 4 0 Q 8 0 8 4 L 8 8')
    expect(roundedPath([[0, 5], [10, 5], [30, 5]])).toBe('M 0 5 L 10 5 L 30 5')
  })

  it('shows degraded states', () => {
    const state = (id: string, accessIds: string[], requireIndependentReview = false) =>
      layoutGraph(optimize(select({ accessIds, requireIndependentReview }))).nodes.find((n) => n.id === id)?.state
    expect(state('role:coding', [])).toBe('uncovered')
    expect(state('reviewer:coding', ['claude-max'])).toBe('same-family')
    expect(state('fallback:coding', ['claude-max'])).toBe('assigned') // Another Claude model, for an outage.
    expect(state('fallback:coding', ['opencode-free'])).toBe('none')
  })
})

describe('simulation overlay', () => {
  it('uses only IDs that exist in the graph, for every preset, task and scenario', () => {
    for (const p of EXAMPLES) {
      const current = optimize(p.selection)
      for (const { text } of SAMPLE_TASKS) {
        for (const scenario of [{}, { primaryUnavailable: true }, { quotaExhausted: true }, { sensitiveInput: true }, { reviewRequested: true }]) {
          const run = simulate(current, text, scenario)
          const overlay = layoutGraph(current, run)
          const nodes = new Set(overlay.nodes.map((n) => n.id))
          const edges = new Set(overlay.edges.map((e) => e.id))
          expect(run.steps.filter((s) => s.nodeId && !nodes.has(s.nodeId))).toEqual([])
          expect(run.steps.filter((s) => s.edgeId && !edges.has(s.edgeId))).toEqual([])
        }
      }
    }
  })

  it('shows the author and reviewer that actually ran', () => {
    const run = simulate(plan, SAMPLE_TASKS[0]!.text, { primaryUnavailable: true })
    const overlay = layoutGraph(plan, run)
    expect(overlay.nodes.find((n) => n.id === 'fallback:complex')).toMatchObject({ active: true, route: run.author })
    expect(overlay.nodes.find((n) => n.id === 'reviewer:complex')).toMatchObject({ active: true, route: run.reviewer })
    expect(overlay.nodes.find((n) => n.id === 'role:coding')!.active).toBe(false)
  })

  it('keeps the planned reviewer in the lane when the task needs none', () => {
    const run = simulate(plan, '', {}, 'coding')
    const reviewer = (p: ReturnType<typeof layoutGraph>) => p.nodes.find((n) => n.id === 'reviewer:coding')
    expect(run.reviewNeeded).toBe(false)
    expect(reviewer(layoutGraph(plan, run))).toEqual(reviewer(layoutGraph(plan)))
  })
})

describe('replacement orchestrator', () => {
  it('runs at an effort its own model supports, not the primary\'s', () => {
    const current = optimize(select({ accessIds: ['mistral-api', 'openai-api'] }))
    const assigned = current.assignments.find((a) => a.role === 'orchestrator')!
    const run = simulate(current, SAMPLE_TASKS[0].text, { quotaExhausted: true })
    const node = layoutGraph(current, run).nodes.find((n) => n.id === 'orchestrator')!
    expect(run.orchestrator!.id).toBe('mistral-api/mistral-5-flash')
    expect(assigned.effort).toBe('medium')
    expect(MODEL_BY_ID.get(node.route!.modelId)!.efforts).not.toContain(assigned.effort)
    expect(node.effort).toBe('high')
  })
})
