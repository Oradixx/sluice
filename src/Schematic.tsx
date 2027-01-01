import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react'
import { Hand, Pin, Plug, Terminal, TriangleAlert } from 'lucide-react'
import { fallbackNode, laneLabel, ORCHESTRATOR_NODE, workNode, type layoutGraph } from './graph'
import { accessLabel, effortLabel, DISPATCH_LABEL, effortOn, familyLabel, modelLabel, routeLabel } from './engine'
import { NO_SCENARIO, SAMPLE_TASKS, simulate } from './simulator'
import { FamilyMark } from './FamilyMark'
import { ReviewMatrix } from './ReviewMatrix'
import { TaskBar } from './TaskBar'
import { gateState, takeover, taskFor, type GateState, type Playback } from './playback'
import { HydraulicCanvas } from './hydraulic/HydraulicCanvas'
import { basinFamily, gateReach, layoutTable, pourTable, svgPath, TABLE_ORDER, tableFamilies, viewId, type Basin } from './hydraulic/geometry'
import { useSize } from './hydraulic/useSize'
import type { Light } from './hydraulic/lighting'
import type { AuthorRoleId, Effort, GraphNode, OrchestrationPlan, Route } from './types'

export type SchematicMode = 'routes' | 'reviews'

const DISPATCH_ICON = { native: Plug, 'external-cli': Terminal, manual: Hand }
const ROLES: AuthorRoleId[] = ['orchestrator', ...TABLE_ORDER]
const EMPTY: Partial<Record<GraphNode['state'], string>> = {
  uncovered: 'No route',
  blocked: 'Blocked by your limits',
  none: 'None available',
}
const roleName = (role: AuthorRoleId) => (role === 'orchestrator' ? 'Direct work' : laneLabel(role))
const classes = (...names: (string | false | undefined)[]) => names.filter(Boolean).join(' ')

// The usual 100px scroll margin can fill the space left by the simulator.
// Keep the caption and basin together, with a small inset when both fit.
function reviewOffset(frame: Element, first: Element) {
  const label = first.getBoundingClientRect()
  const basin = first.querySelector('.ring')?.getBoundingClientRect() ?? label
  const top = Math.min(label.top, basin.top)
  const height = Math.max(label.bottom, basin.bottom) - top
  const inset = Math.max(0, Math.min(8, (frame.clientHeight - height) / 2))
  return top - frame.getBoundingClientRect().top - inset
}

export function jumpToReviews() {
  const first = document.querySelector<HTMLButtonElement>('.table .node.reviewer')
  const frame = first?.closest('.viewport')
  if (!first || !frame) return
  first.focus({ preventScroll: true })
  frame.scrollTop += reviewOffset(frame, first)
}

/** Caption heights with the real font, so the canals can keep clear of every line. */
function useCaptionHeights(table: RefObject<HTMLElement | null>) {
  const [heights, setHeights] = useState<Record<string, number>>({})
  const measure = useCallback(() => {
    const next: Record<string, number> = {}
    for (const el of table.current?.querySelectorAll<HTMLElement>('[data-caption]') ?? []) {
      if (el.offsetHeight) next[el.dataset.caption!] = el.offsetHeight
    }
    const ids = Object.keys(next)
    // oxlint-disable-next-line react/set-state-in-effect -- Only the laid out DOM knows the heights.
    setHeights((old) => (!ids.length || (ids.length === Object.keys(old).length && ids.every((id) => old[id] === next[id])) ? old : next))
  }, [table])
  // After every render: any setting can change a line of text. Equal heights stop the loop.
  useLayoutEffect(measure)
  useEffect(() => {
    document.fonts?.addEventListener('loadingdone', measure)
    return () => document.fonts?.removeEventListener('loadingdone', measure)
  }, [measure])
  return heights
}

type Props = {
  light: Light
  mode: SchematicMode
  setMode: (mode: SchematicMode) => void
  graph: ReturnType<typeof layoutGraph>
  hidden: boolean
  playback?: Playback | undefined
  setPlayback: (next?: Playback | ((old?: Playback) => Playback | undefined)) => void
  plan: OrchestrationPlan
  inspect: (id: string) => void
  selected?: string | undefined
  /** Whether every backup loop shows. */
  show: boolean
  simulating: boolean
  setSimulating: (open: boolean) => void
  gauges: ReactNode
  onReviewOverflow: (count: number) => void
  renderReviewInspector: (tracedBasin: string | undefined) => ReactNode
}
export function Schematic({ light, mode, setMode, graph, hidden, playback, setPlayback, plan, inspect, selected, show, simulating, setSimulating, gauges, onReviewOverflow, renderReviewInspector }: Props) {
  const [task, setTask] = useState(SAMPLE_TASKS[0].text)
  const [scenario, setScenario] = useState(NO_SCENARIO)
  /** The type of work the user picked. Without it, keywords decide. */
  const [work, setWork] = useState<AuthorRoleId>()
  /** The gate under the pointer or the focus. It shows what it would do before anyone uses it. */
  const [aimed, aim] = useState<AuthorRoleId>()
  const viewport = useRef<HTMLDivElement>(null)
  const table = useRef<HTMLDivElement>(null)
  const size = useSize(viewport, { width: 1100, height: 640 })
  const heights = useCaptionHeights(table)
  const run = playback?.result
  const index = playback?.index ?? 0
  const playing = playback?.playing ?? false
  const current = run?.steps[index]
  const last = !!run && index + 1 >= run.steps.length
  const simulated = run?.classification.role
  const flowing = playing && !last && !hidden

  const map = useMemo(() => {
    const assigned = new Map(plan.assignments.map((a) => [a.role, a]))
    return layoutTable({
      ...size,
      families: tableFamilies(plan, run),
      authorOf: (role) => assigned.get(role)?.primary.family,
      effortOf: (role) => assigned.get(role)?.effort,
      backup: (role) => (show && !!assigned.get(role)?.fallbacks.length) || (!!run?.usedFallback && role === run.classification.role),
      heights,
      trace: run && { role: run.classification.role, family: run.author?.family, fallback: run.usedFallback },
    })
  }, [plan, run, size, show, heights])
  const tracedBasin = simulated && map.reviews[simulated]
  const activeId = current?.nodeId ? viewId(current.nodeId, map) : undefined
  const scene = useMemo(
    () => ({ width: map.width, height: map.height, k: map.k, shapes: map.shapes, inks: pourTable(map, plan, run, index) }),
    [map, plan, run, index],
  )

  useEffect(() => {
    if (hidden || !run || !playing || last) return
    const id = setTimeout(() => setPlayback((p) => p && { ...p, index: Math.min(p.index + 1, p.result.steps.length - 1) }), 1800)
    return () => clearTimeout(id)
  }, [hidden, playing, last, index, run, setPlayback])
  useEffect(() => {
    if (viewport.current) viewport.current.scrollTop = 0
  }, [mode])
  useEffect(() => {
    if (!hidden && activeId) document.getElementById(activeId)?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [hidden, activeId, mode, run, map])

  useLayoutEffect(() => {
    const frame = viewport.current
    const river = table.current
    if (!frame || !river || hidden || mode !== 'routes') return
    const basins = [...river.querySelectorAll<HTMLElement>('.node.reviewer')]
    // On the vertical river the reviewers are interleaved with authors. The shortcut
    // leads to the first one, so retire it once that basin is in reach.
    const targets = map.wide ? basins : basins.slice(0, 1)
    const update = () => {
      const bottom = frame.getBoundingClientRect().bottom
      const below = targets.some((el) => el.getBoundingClientRect().bottom > bottom)
      // If the row itself is taller than the viewport, stop offering a jump to the same spot.
      onReviewOverflow(below && reviewOffset(frame, basins[0]) > 0.5 ? basins.length : 0)
    }
    update()
    frame.addEventListener('scroll', update)
    // Wrapping the gauges can push the entire river down without resizing the viewport.
    const gauges = frame.querySelector(':scope > .gauges')
    const observer = gauges && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null
    if (gauges) observer?.observe(gauges)
    return () => {
      frame.removeEventListener('scroll', update)
      observer?.disconnect()
    }
  }, [map, hidden, mode, onReviewOverflow])

  const reset = () => setPlayback(undefined)
  function start(next = { task, work }, nextScenario = scenario, gate?: string) {
    setMode('routes')
    setPlayback({ plan, gate, result: simulate(plan, next.task, nextScenario, next.work), index: 0, playing: true })
  }
  function turnGate(role: AuthorRoleId, reopen: boolean) {
    const nextScenario = { ...scenario, primaryUnavailable: !reopen }
    setScenario(nextScenario)
    if (reopen) return reset()
    const next = taskFor(role, task)
    setTask(next.task)
    setWork(next.work)
    setSimulating(true)
    start(next, nextScenario, roleName(role))
  }

  /** Follows the basin's outline, so that its water is a target too. */
  function ring(id: string, caption: { x: number; y: number }) {
    const basin: Basin | undefined = map.basins[id]
    if (!basin) return null
    const pad = basin.r + (basin.r < 14 ? 3 : 5)
    const style = {
      left: basin.x0 - pad - caption.x,
      top: basin.y - pad - caption.y,
      width: basin.x1 - basin.x0 + 2 * pad,
      height: 2 * pad,
    }
    return <i className="ring" style={style} />
  }
  function caption(id: string, children: ReactNode) {
    const at = map.captions[id]
    if (!at) return null
    return (
      <div key={id} data-caption={id} className="caption" style={{ left: at.x, top: at.y, width: at.width, textAlign: at.align }}>
        {children}
      </div>
    )
  }
  function facts(route: Route, effort: Effort | null | undefined, badge: ReactNode, brief = false) {
    const Icon = DISPATCH_ICON[route.dispatch]
    const how = DISPATCH_LABEL[route.dispatch]
    const level = effort && effortLabel(route, effort)
    return (
      <>
        <span>
          <FamilyMark family={route.family} /> {accessLabel(route)}
        </span>
        {badge || (
          <span className="how">
            <Icon aria-hidden="true" />
            {level ? `${level[0].toUpperCase() + level.slice(1)}${brief ? '' : ' effort'}, ${how[0].toLowerCase() + how.slice(1)}` : how}
          </span>
        )}
      </>
    )
  }
  const asksFor = (id: string, route?: Route | null) =>
    run?.steps.some((s) => s.askFirst && s.route?.id === route?.id && s.nodeId === id) && <em className="badge ask">Asks first</em>

  /** The orchestrator, its own direct work, or a specialist. */
  function author(n: GraphNode) {
    const direct = n.kind === 'junction'
    const blocked = activeId === n.id && current?.kind === 'blocked'
    const pinWarning = !direct && plan.diagnostics.warnings.some((w) => w.roles.includes(n.role) && w.code.startsWith('PIN_'))
    const warn = blocked || pinWarning || !['assigned', 'direct-work'].includes(n.state)
    const stopped = gateState(n.role, plan, run).reason
    const badge =
      n.kind !== 'orchestrator' && stopped ? (
        <em className="badge out">{stopped}</em>
      ) : blocked ? (
        <em className="badge out">Blocked</em>
      ) : (
        asksFor(n.id, n.route)
      )
    return (
      <button
        id={n.id}
        className={classes('node', n.kind, !n.route && !direct && 'empty', warn && 'warn', run && !n.active && 'idle', activeId === n.id && 'active')}
        aria-pressed={selected === n.id}
        title={`${direct ? roleName(n.role) : laneLabel(n.role)} · ${n.route ? routeLabel(n.route) : direct ? 'Runs on the orchestrator' : EMPTY[n.state]}`}
        onClick={() => inspect(n.id)}
      >
        {ring(n.id, map.captions[n.id])}
        <span className="role">
          {direct ? 'Direct work' : laneLabel(n.role)}
          {n.pinned && <Pin aria-label="Pinned" />}
          {warn && <TriangleAlert role="img" aria-label={blocked ? 'Blocked' : pinWarning ? 'Ineligible pin' : n.state} />}
        </span>
        {direct ? (
          badge
        ) : (
          <>
            <strong>{n.route ? modelLabel(n.route) : (EMPTY[n.state] ?? n.state)}</strong>
            {n.route && facts(n.route, n.effort, badge, map.wide && n.kind === 'specialist')}
          </>
        )}
      </button>
    )
  }
  function backup(n: GraphNode) {
    const name = n.outageOnly ? 'Outage backup' : 'Backup'
    const replacing = n.active && !!run?.usedFallback
    if (!show && !replacing) return null
    const quiet = n.role === 'orchestrator' && !replacing
    return (
      <button
        id={n.id}
        className={classes('node fallback', replacing && 'replacing', !n.route && 'empty', run && !n.active && 'idle', activeId === n.id && 'active')}
        aria-pressed={selected === n.id}
        aria-label={quiet ? `${name} for Direct work: ${n.route ? modelLabel(n.route) : 'none'}` : undefined}
        title={`${roleName(n.role)} · ${name} · ${n.route ? routeLabel(n.route) : 'None available'}${n.outageOnly ? ' · Same quota, for an outage only' : ''}${n.extraCount ? ` · ${n.extraCount} more` : ''}`}
        onClick={() => inspect(n.id)}
      >
        {ring(n.id, map.captions[workNode(n.role)])}
        {!quiet && (
          <span className="line">
            {n.route ? <FamilyMark family={n.route.family} /> : null}{' '}
            {replacing ? (
              <>
                <em className="badge on">Active fallback</em> {n.role !== 'orchestrator' && <b>{n.route && modelLabel(n.route)}</b>}{' '}
                {asksFor(workNode(n.role), n.route)}
              </>
            ) : n.route ? (
              `${name} ${modelLabel(n.route)}`
            ) : (
              'No backup'
            )}
          </span>
        )}
      </button>
    )
  }
  function reviewer(id: string) {
    const family = basinFamily(id)!
    const roles = TABLE_ORDER.filter((role) => map.reviews[role] === id)
    if (simulated === 'orchestrator' && map.reviews.orchestrator === id) roles.unshift(simulated)
    const entry = plan.review.find((r) => r.authorFamily === family)
    const step = run?.author?.family === family && tracedBasin === id ? run.steps.find((s) => s.nodeId?.startsWith('reviewer:')) : undefined
    const route = step ? step.route : entry?.reviewers[0]
    const same = route?.family === family
    const state = step ? 'blocked' : (entry?.status ?? 'none')
    const blocked = step?.kind === 'blocked'
    return (
      <button
        id={id}
        className={classes('node reviewer', !route && 'empty', (!route || same) && 'warn', run && !step && 'idle', activeId === id && 'active')}
        aria-pressed={selected === id}
        aria-description={roles.length ? `Work from ${roles.map(roleName).join(', ')}` : undefined}
        title={`Review of ${familyLabel(family)} work · ${route ? routeLabel(route) : 'No reviewer'}`}
        onClick={() => inspect(id)}
      >
        {ring(id, map.captions[id])}
        <span className="role">
          {familyLabel(family)} work, reviewed by
          {(!route || same) && <TriangleAlert role="img" aria-label={blocked ? 'Blocked' : same ? 'Same family' : state} />}
        </span>
        <strong>{route ? modelLabel(route) : blocked ? 'Nobody available' : state === 'blocked' ? 'Blocked by your limits' : 'No reviewer'}</strong>
        {route &&
          facts(
            route,
            effortOn(plan, route, 'review'),
            same ? <em className="badge out">Same family</em> : step?.askFirst && <em className="badge ask">Asks first</em>,
          )}
      </button>
    )
  }
  /** What the gate does when used now. Said before the click, on the table and to screen readers. */
  function effect(role: AuthorRoleId, { kind, reason }: GateState): [action: string, result: string] | undefined {
    const primary = plan.assignments.find((a) => a.role === role)?.primary
    if (!primary) return
    if (kind === 'closed') return ['Reopen', `${modelLabel(primary)} comes back`]
    if (kind === 'stopped') return [reason!, 'Close to also mark the primary unavailable']
    if (kind === 'linked') return [reason!, `Same ${reason === 'Quota empty' ? 'quota' : 'route'} as ${roleName(simulated!)}`]
    const next = taskFor(role, task)
    return ['Close', takeover(simulate(plan, next.task, { ...scenario, primaryUnavailable: true }, next.work))]
  }
  function gate(role: AuthorRoleId) {
    const { x, y, r, side } = map.gates[role]
    const state = gateState(role, plan, run)
    const { kind, reason } = state
    const hint = effect(role, state)
    const reach = gateReach(r)
    // Beside the open plate. Above it where the canal runs across, except under the orchestrator.
    const left = side === 'right' ? x + reach + 8 : x - 14
    const tag = {
      left,
      top: side === 'right' ? y : side === 'down' ? y + reach + 8 : y - reach - 8,
      maxWidth: Math.min(250, map.width - left - 8),
    }
    return (
      <Fragment key={'gate:' + role}>
        <button
          className={classes('gate', side, kind, kind !== 'open' && 'shut')}
          aria-label={`Close ${roleName(role)} gate to simulate unavailability` + (kind === 'stopped' ? ` (already stopped: ${reason})` : '')}
          aria-pressed={kind === 'closed'}
          aria-description={hint?.join('. ')}
          title={kind === 'dry' ? 'No route to close' : undefined}
          disabled={kind === 'dry'}
          onClick={() => turnGate(role, kind === 'closed')}
          onPointerEnter={() => aim(role)}
          onPointerLeave={() => aim(undefined)}
          onFocus={(e) => e.currentTarget.matches(':focus-visible') && aim(role)}
          onBlur={() => aim(undefined)}
          style={{ left: x, top: y, '--r': `${r}px` } as CSSProperties}
        >
          <i className="plate" />
          <i className="pier" />
          <i className="pier guide" />
        </button>
        {aimed === role && hint && (
          <span className={classes('gate-tag', side)} style={tag} aria-hidden="true">
            <b>{hint[0]}</b> · {hint[1]}
          </span>
        )}
      </Fragment>
    )
  }

  const nodeOf = new Map(graph.nodes.map((n) => [n.id, n]))
  const cells = (role: AuthorRoleId) => {
    const [work, fallback] = [nodeOf.get(workNode(role)), nodeOf.get(fallbackNode(role))]
    return [
      gate(role),
      caption(
        workNode(role),
        <>
          {work && author(work)}
          {fallback && backup(fallback)}
        </>,
      ),
    ]
  }
  const main = (
    <main>
      <div className="viewport" ref={viewport}>
        {mode === 'reviews' ? (
          <div className="matrixView">
            {gauges}
            <ReviewMatrix plan={plan} light={light} hidden={hidden} inspect={inspect} selected={selected} />
          </div>
        ) : (
          <>
            {!map.wide && gauges}
            <div
              ref={table}
              className={classes('table', map.wide ? 'wide' : 'tall', map.wide && map.width > 1300 && 'roomy')}
              style={{ height: map.height }}
            >
              <HydraulicCanvas scene={scene} light={light} live={flowing} paused={hidden} />
              <svg width={map.width} height={map.height} role="img" aria-label="Routing connections between agents">
                {graph.edges
                  .filter((e) => map.edges[e.id] && (e.visibility === 'default' || e.active || (show && e.kind !== 'fallback-review')))
                  .filter((e) => !(run?.usedFallback && e.role === simulated && e.kind === 'review'))
                  .sort((a, b) => Number(current?.edgeId === a.id) - Number(current?.edgeId === b.id))
                  .map((e) => (
                    <path
                      key={e.id}
                      data-edge={e.id}
                      className={classes(e.kind, current?.edgeId === e.id && 'trace', current?.edgeId === e.id && flowing && 'flowing', !run && e.kind === 'fallback' && e.role === aimed && 'detour')}
                      // Work that finds its gate shut stops against the plate.
                      d={svgPath(current?.edgeId === e.id && e.kind === 'delegation' && current.kind !== 'execute' ? map.upstream[e.role] : map.edges[e.id])}
                      fill="none"
                    />
                  ))}
              </svg>
              {map.wide && gauges}
              {caption(ORCHESTRATOR_NODE, author(nodeOf.get(ORCHESTRATOR_NODE)!))}
              {ROLES.map(cells)}
              {Object.keys(map.basins)
                .filter(basinFamily)
                .map((id) => caption(id, reviewer(id)))}
            </div>
          </>
        )}
      </div>
      {simulating && (
        <TaskBar
          hidden={hidden}
          task={task}
          setTask={(next) => {
            reset()
            setTask(next)
          }}
          roles={ROLES.map((role) => [role, roleName(role)])}
          work={work}
          setWork={(next) => {
            reset()
            setWork(next)
          }}
          scenario={scenario}
          setScenario={(next) => {
            reset()
            setScenario(next)
          }}
          playback={playback}
          setPlayback={setPlayback}
          start={() => start()}
          close={() => setSimulating(false)}
        />
      )}
    </main>
  )
  return <>{main}{renderReviewInspector(tracedBasin)}</>
}
