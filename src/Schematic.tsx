import { useEffect, useMemo, useRef, useState, type Ref } from 'react'
import {
  Plug,
  Terminal,
  Hand,
  Pin,
  TriangleAlert,
  Minus,
  Plus,
  Maximize,
  List,
  Network,
  Table2,
  SlidersHorizontal,
  GitBranch,
  Play,
  Pause,
  StepForward,
  RotateCcw,
  ChevronUp,
  ChevronDown,
  FlaskConical,
} from 'lucide-react'
import { layoutGraph, laneLabel, ORCHESTRATOR_NODE, workNode } from './graph'
import { accessLabel, modelLabel, DISPATCH_LABEL, routeLabel } from './engine'
import { simulate, classifyTask, NO_SCENARIO, SAMPLE_TASKS } from './simulator'
import { FamilyMark } from './FamilyMark'
import { ReviewMatrix } from './ReviewMatrix'
import { isCustomTask, primaryOutage, taskFor, type Playback } from './playback'
import { HydraulicCanvas } from './hydraulic/HydraulicCanvas'
import { SupplyRail } from './hydraulic/SupplyRail'
import { laneFor, layoutMap, mapHeight, minMapWidth, pourMap, svgPath, TABLE_ORDER } from './hydraulic/geometry'
import { useSize } from './hydraulic/useSize'
import type { Light } from './hydraulic/lighting'
import type { AuthorRoleId, GraphNode, OrchestrationPlan, Dispatch, SimulationScenario } from './types'

export type SchematicMode = 'diagram' | 'list' | 'matrix'

export function Glyph({ type }: { type: Dispatch }) {
  const Icon = { native: Plug, 'external-cli': Terminal, manual: Hand }[type]
  return <Icon role="img" aria-label={DISPATCH_LABEL[type]} />
}

const LIST_ORDER: AuthorRoleId[] = ['orchestrator', ...TABLE_ORDER.filter((r) => r !== 'orchestrator')]
const SCENARIOS: [keyof SimulationScenario, string][] = [
  ['primaryUnavailable', 'Primary unavailable'],
  ['quotaExhausted', 'Quota exhausted'],
  ['sensitiveInput', 'Sensitive input'],
]
const EMPTY: Partial<Record<GraphNode['state'], string>> = {
  uncovered: 'No route',
  blocked: 'Blocked by your limits',
  none: 'None available',
}
const VIEWS = [
  ['diagram', 'Diagram view', Network],
  ['list', 'List view', List],
  ['matrix', 'Review Matrix', Table2],
] as const

type Props = {
  mobile: boolean
  light: Light
  mode: SchematicMode
  setMode: (mode: SchematicMode) => void
  graph: ReturnType<typeof layoutGraph>
  hidden: boolean
  playback?: Playback
  setPlayback: (next?: Playback | ((old?: Playback) => Playback | undefined)) => void
  plan: OrchestrationPlan
  inspect: (n: GraphNode) => void
  selected?: string
  show: boolean
  toggle: () => void
  configure: () => void
}
export function Schematic({
  mobile,
  light,
  mode,
  setMode,
  graph,
  hidden,
  playback,
  setPlayback,
  plan,
  inspect,
  selected,
  show,
  toggle,
  configure,
}: Props) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({}),
    [zoom, setZoom] = useState<number>()
  const [open, expand] = useState(false),
    [task, setTask] = useState(SAMPLE_TASKS[0].text),
    [scenario, setScenario] = useState(NO_SCENARIO),
    [note, setNote] = useState('')
  const viewport = useRef<HTMLDivElement>(null)
  const log = useRef<HTMLOListElement>(null)
  const rows = useRef<HTMLDivElement>(null)
  const size = useSize(viewport, { width: 1100, height: 640 })
  const run = playback?.result
  const index = playback?.index ?? 0
  const playing = playback?.playing ?? false
  const current = run?.steps[index],
    last = !!run && index + 1 >= run.steps.length
  const list = mode === 'list'
  const activeId = list && current?.nodeId === workNode('orchestrator') ? ORCHESTRATOR_NODE : current?.nodeId
  const outage = run ? primaryOutage(run, plan) : null
  const simulated = run?.classification.role
  const flowing = playing && !last && !hidden

  const visible = show || !!run?.usedFallback
  const lane = laneFor(size.height)
  const minWidth = minMapWidth(visible)
  const fit = Math.min(1, size.height / mapHeight(lane), size.width / minWidth)
  const scale = zoom === 0 ? fit : (zoom ?? Math.max(0.8, Math.min(1, size.width / minWidth)))
  const width = Math.round(Math.min(1720, Math.max(minWidth, zoom ? size.width : size.width / scale)))
  const efforts = plan.assignments.map((a) => a.role + ':' + a.effort).join()
  const map = useMemo(() => {
    const byRole = new Map(efforts.split(',').map((e) => e.split(':') as [AuthorRoleId, 'low']))
    return layoutMap({ width, lane, fallbacks: visible }, (role) => byRole.get(role))
  }, [width, lane, visible, efforts])
  const scene = useMemo(
    () => ({ width: map.width, height: map.height, k: map.k, shapes: map.shapes, inks: pourMap(map, plan, run, index) }),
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
    if (!hidden && activeId)
      document.getElementById(activeId)?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [hidden, activeId, mode, mobile, run, scale, size])
  useEffect(() => {
    if (hidden || !open || !current || !log.current) return
    log.current.scrollTop = log.current.scrollHeight
    log.current.lastElementChild?.scrollIntoView?.({ block: 'nearest' })
  }, [hidden, open, current])

  function reset() {
    setPlayback(undefined)
    setNote('')
  }
  function start(nextTask = task, nextScenario = scenario) {
    if (mode === 'matrix') setMode(mobile ? 'list' : 'diagram')
    setPlayback({ plan, result: simulate(plan, nextTask, nextScenario), index: 0, playing: true })
  }
  function turnGate(role: AuthorRoleId, reopen: boolean) {
    const nextScenario = { ...scenario, primaryUnavailable: !reopen }
    setScenario(nextScenario)
    if (reopen) return reset()
    const nextTask = taskFor(role, task)
    const routed = classifyTask(nextTask).role
    setTask(nextTask)
    expand(true)
    setNote(
      routed !== role && isCustomTask(nextTask)
        ? `Your task goes to ${routed === 'orchestrator' ? 'Direct work' : laneLabel(routed)}, so that gate closes. Pick a sample task to test ${role === 'orchestrator' ? 'Direct work' : laneLabel(role)}.`
        : '',
    )
    start(nextTask, nextScenario)
  }

  function node(n: GraphNode) {
    // The junction has no route of its own: direct work runs on the orchestrator's.
    const assignment = plan.assignments.find((a) => a.role === n.role)
    const route = n.kind === 'junction' ? (assignment?.primary ?? null) : n.route
    const effort = n.kind === 'junction' ? (assignment?.effort ?? null) : n.effort
    const replaced = n.role === simulated && n.kind !== 'reviewer' && n.kind !== 'fallback' && (n.kind !== 'orchestrator' || list)
    const replacing = n.kind === 'fallback' && n.active && !!run?.usedFallback
    const title =
      n.kind === 'junction'
        ? 'Direct work'
        : n.kind === 'reviewer'
          ? n.state === 'same-family'
            ? 'Same-family review'
            : 'Review'
          : n.kind === 'fallback'
            ? 'Fallback'
            : list && n.kind === 'orchestrator'
              ? laneLabel(n.role) + ' · Direct work'
              : laneLabel(n.role)
    const pinWarning = plan.diagnostics.warnings.some(
      (w) =>
        w.roles.includes(n.role) &&
        w.code.startsWith('PIN_') &&
        n.kind !== 'reviewer' &&
        n.kind !== 'fallback',
    )
    const blocked = activeId === n.id && current?.kind === 'blocked'
    const warn = blocked || pinWarning || !['assigned', 'direct-work', 'none'].includes(n.state)
    const box = map.boxes[n.id]
    const asks = run?.steps.some((s) => s.askFirst && s.route?.id === route?.id && (s.nodeId === n.id || replacing))
    return (
      <button
        id={n.id}
        key={n.id}
        aria-description={list && mobile ? laneLabel(n.role) : undefined}
        className={[
          'node',
          n.kind,
          replacing ? 'replacing' : '',
          route ? '' : 'empty',
          warn ? 'warn' : '',
          run && !n.active ? 'idle' : '',
          activeId === n.id ? 'active' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        aria-pressed={selected === n.id}
        title={laneLabel(n.role) + ' · ' + title + ' · ' + (route ? routeLabel(route) : (EMPTY[n.state] ?? n.state))}
        onClick={() => inspect(n)}
        style={list || !box ? undefined : { left: box.x, top: box.y, width: box.width, height: box.height }}
      >
        <span className="role">
          <span>
            {list && !mobile && !replacing && (n.kind === 'reviewer' || n.kind === 'fallback') ? laneLabel(n.role) + ' / ' : ''}
            {replacing ? <em className="badge on">Active fallback</em> : title}
            {!replacing && n.extraCount > 0 && ' +' + n.extraCount}
          </span>
          {n.pinned && <Pin aria-label="Pinned" />}
          {warn && (
            <TriangleAlert role="img" aria-label={blocked ? 'Blocked' : pinWarning ? 'Ineligible pin' : n.state} />
          )}
          {route && (
            <small className="dispatch">
              <Glyph type={route.dispatch} />
              <span className="dispatch-name" aria-hidden="true">
                {route.dispatch === 'external-cli' ? 'CLI' : DISPATCH_LABEL[route.dispatch]}
              </span>
              {effort && <b title={effort + ' effort'}>{effort}</b>}
            </small>
          )}
        </span>
        <span className="model">
          {route && <FamilyMark family={route.family} />}
          <strong>{route ? modelLabel(route) : (EMPTY[n.state] ?? n.state)}</strong>
          {replaced && outage && <em className="badge out">{outage}</em>}
          {asks && <em className="badge ask">Asks first</em>}
          {route && !(replaced && outage) && !asks && <small className="access">{accessLabel(route)}</small>}
        </span>
      </button>
    )
  }
  function gate(role: AuthorRoleId) {
    const at = map.gates[role]
    const covered = plan.assignments.some((a) => a.role === role)
    // What the user asked of this gate, apart from what the run made of it: an outage can
    // block the orchestrator before the specialist, and quota can stop water on an open gate.
    const closed = role === simulated && !!run?.scenario.primaryUnavailable
    const stopped = role === simulated ? outage : null
    const shut = closed || !!stopped
    const label = role === 'orchestrator' ? 'Direct work' : laneLabel(role)
    return (
      <button
        key={'gate:' + role}
        className={'gate' + (shut || !covered ? ' shut' : '') + (list || at.vertical ? '' : ' across')}
        aria-label={
          `Close ${label} gate to simulate unavailability` + (stopped && !closed ? ` (already stopped: ${stopped})` : '')
        }
        aria-pressed={closed}
        title={
          !covered
            ? 'No route to close'
            : closed
              ? `Reopen the ${label} gate`
              : stopped
                ? `${stopped}. Close the ${label} gate to also mark its primary unavailable`
                : `Close the ${label} gate and see who takes over`
        }
        disabled={!covered}
        onClick={() => turnGate(role, closed)}
        style={list ? undefined : { left: at.x, top: at.y }}
      >
        <i className="leaf" />
      </button>
    )
  }
  const nodes = graph.nodes.filter((n) => show || n.active || n.kind !== 'fallback')
  const lanes = LIST_ORDER.map((role) => {
    const assigned = plan.assignments.find((a) => a.role === role)
    const running = role === simulated && run?.usedFallback ? run.author : assigned?.primary
    return { role, family: running?.family, wet: !!assigned && (!run || role === simulated || role === 'orchestrator') }
  })
  return (
    <main>
      <div className="toolbar">
        <button className="compact" onClick={configure}>
          <SlidersHorizontal />
          Configure
        </button>
        <div className="segments" role="group" aria-label="Schematic layout">
          {VIEWS.map(([id, label, Icon]) => (
            <button key={id} aria-pressed={mode === id} onClick={() => setMode(id)}>
              <Icon />
              {label}
            </button>
          ))}
        </div>
        {mode !== 'matrix' && (
          <button className="switch" aria-pressed={show} onClick={toggle}>
            <GitBranch />
            Show fallbacks
          </button>
        )}
        {mode === 'diagram' && (
          <div className="group">
            <button aria-label="Zoom out" onClick={() => setZoom(Math.max(0.3, scale - 0.1))}>
              <Minus />
            </button>
            <button title="Fit schematic" aria-label="Fit schematic" onClick={() => setZoom(0)}>
              <Maximize />
              {Math.round(scale * 100)}%
            </button>
            <button aria-label="Zoom in" onClick={() => setZoom(Math.min(2, scale + 0.1))}>
              <Plus />
            </button>
          </div>
        )}
      </div>
      <div className="viewport" ref={viewport}>
        {mode === 'matrix' && <ReviewMatrix plan={plan} />}
        {list && (
          <div className={'list' + (run ? ' tracing' : '')} ref={rows}>
            <SupplyRail
              list={rows}
              lanes={lanes}
              host={(run ? run.orchestrator : plan.assignments.find((a) => a.role === 'orchestrator')?.primary)?.family}
              light={light}
              live={flowing}
              paused={hidden}
            />
            {LIST_ORDER.map((role) => {
              const [primary, ...routes] = nodes.filter((n) => n.role === role && n.kind !== 'junction')
              const row = (children: React.ReactNode) => (
                <div className="lane" key={role} data-lane={role}>
                  {children}
                </div>
              )
              if (!primary) return null
              if (!mobile || !routes.length) {
                return row(
                  <>
                    {node(primary)}
                    {gate(role)}
                    {routes.map(node)}
                  </>,
                )
              }
              const following = routes.some((n) => n.id === activeId)
              const revealed = following || !!expanded[role]
              return row(
                <>
                  {node(primary)}
                  {gate(role)}
                  <button
                    className="disclosure"
                    aria-label={laneLabel(role) + ' routes'}
                    aria-expanded={revealed}
                    disabled={following}
                    onClick={() => setExpanded({ ...expanded, [role]: !revealed })}
                  >
                    <ChevronDown />
                  </button>
                  {revealed && routes.map(node)}
                </>,
              )
            })}
          </div>
        )}
        {mode === 'diagram' && (
          <div className="frame" style={{ width: map.width * scale, height: map.height * scale }}>
            <div
              className={'sheet' + (run ? ' tracing' : '')}
              style={{ width: map.width, height: map.height, transform: scale === 1 ? undefined : 'scale(' + scale + ')' }}
            >
              <HydraulicCanvas scene={scene} light={light} live={flowing} paused={hidden} />
              {map.headers.map((c, i) => (
                <h4 key={c.id} style={{ left: c.x, width: c.width }}>
                  <i>0{i + 1}</i>
                  {c.label}
                </h4>
              ))}
              <svg
                width={map.width}
                height={map.height}
                role="img"
                aria-label="Routing connections between agents"
              >
                {graph.edges
                  .filter(
                    (e) => e.visibility === 'default' || e.active || (show && e.kind !== 'fallback-review'),
                  )
                  .filter((e) => !(run?.usedFallback && e.role === simulated && e.kind === 'review'))
                  .sort((a, b) => Number(current?.edgeId === a.id) - Number(current?.edgeId === b.id))
                  .map((e) => (
                    <path
                      key={e.id}
                      className={e.kind + (current?.edgeId === e.id ? (flowing ? ' trace flowing' : ' trace') : '')}
                      d={svgPath(map.edges[e.id])}
                      fill="none"
                    />
                  ))}
              </svg>
              {nodes.filter((n) => n.kind === 'orchestrator').map(node)}
              {TABLE_ORDER.map((role) => [
                gate(role),
                ...nodes.filter((n) => n.role === role && n.kind !== 'orchestrator').map(node),
              ])}
            </div>
          </div>
        )}
      </div>
      <div className="legend">
        {mode !== 'matrix' && <span className="hint">Select a basin to inspect · Close a gate to simulate failure</span>}
        <span className="key">
          <Glyph type="native" />
          Native <Glyph type="external-cli" />
          External CLI <Glyph type="manual" />
          Manual <b />
          Dyed canal: active route <b className="dry" />
          Dry canal: fallback
        </span>
      </div>
      <div className="tray">
        <button className="trayTitle" aria-expanded={open} onClick={() => expand(!open)}>
          <FlaskConical />
          Task simulator <small>Routing preview — no model calls or credits used</small>
          <ChevronUp />
        </button>
        {open && (
          <div className="simulation">
            <div>
              <div className="chips">
                {SAMPLE_TASKS.map((t) => (
                  <button
                    key={t.id}
                    aria-pressed={task === t.text}
                    onClick={() => {
                      reset()
                      setTask(t.text)
                    }}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <form
                className="task"
                onSubmit={(e) => {
                  e.preventDefault()
                  start()
                }}
              >
                <input
                  aria-label="Task"
                  placeholder="Describe a task"
                  value={task}
                  onChange={(e) => {
                    reset()
                    setTask(e.target.value)
                  }}
                />
                <button className="primary" disabled={!task.trim()}>
                  <Play />
                  Simulate
                </button>
              </form>
              <div className="chips scenario">
                {SCENARIOS.map(([k, label]) => (
                  <label key={k}>
                    <input
                      type="checkbox"
                      checked={scenario[k]}
                      onChange={() => {
                        reset()
                        setScenario({ ...scenario, [k]: !scenario[k] })
                      }}
                    />
                    {label}
                  </label>
                ))}
              </div>
              {note && (
                <p className="note" role="status">
                  {note}
                </p>
              )}
            </div>
            {run && playback && (
              <div className="playback">
                <div className="chips">
                  <button disabled={last} onClick={() => setPlayback({ ...playback, playing: !playing })}>
                    {playing && !last ? (
                      <>
                        <Pause />
                        Pause
                      </>
                    ) : (
                      <>
                        <Play />
                        Play
                      </>
                    )}
                  </button>
                  <button
                    disabled={last}
                    onClick={() =>
                      setPlayback({ ...playback, playing: false, index: Math.min(index + 1, run.steps.length - 1) })
                    }
                  >
                    <StepForward />
                    Step
                  </button>
                  <button onClick={() => start()}>
                    <RotateCcw />
                    Replay
                  </button>
                  <small className="progress">
                    {index + 1} of {run.steps.length}
                  </small>
                </div>
                <Log log={log}>
                  {run.steps.slice(0, index + 1).map((t) => (
                    <li key={t.index} className={t.kind} aria-current={t === current ? 'step' : undefined}>
                      <strong>{t.title}</strong>{' '}
                      {t.askFirst && <b className="badge ask">Payment approval required</b>} <span>{t.detail}</span>
                    </li>
                  ))}
                </Log>
              </div>
            )}
          </div>
        )}
      </div>
    </main>
  )
}

function Log({ log, children }: { log: Ref<HTMLOListElement>; children: React.ReactNode }) {
  return (
    <ol ref={log} className="log" aria-live="polite" aria-label="Simulation trace" tabIndex={0}>
      {children}
    </ol>
  )
}
