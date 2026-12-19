import { useEffect, useRef, useState } from 'react'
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
  FlaskConical,
} from 'lucide-react'
import { layoutGraph, laneLabel } from './graph'
import { accessLabel, modelLabel, DISPATCH_LABEL, routeLabel } from './engine'
import { simulate, NO_SCENARIO, SAMPLE_TASKS } from './simulator'
import type { GraphNode, OrchestrationPlan, Dispatch, SimulationResult } from './types'

export function Glyph({ type }: { type: Dispatch }) {
  const Icon = { native: Plug, 'external-cli': Terminal, manual: Hand }[type]
  return <Icon role="img" aria-label={DISPATCH_LABEL[type]} />
}
type Props = {
  graph: ReturnType<typeof layoutGraph>
  hidden: boolean
  run?: SimulationResult
  setRun: (preview?: { plan: OrchestrationPlan; result: SimulationResult }) => void
  plan: OrchestrationPlan
  inspect: (n: GraphNode) => void
  selected?: string
  show: boolean
  toggle: () => void
  matrix: () => void
  configure: () => void
}
export function Schematic({
  graph,
  hidden,
  run,
  setRun,
  plan,
  inspect,
  selected,
  show,
  toggle,
  matrix,
  configure,
}: Props) {
  const [list, setList] = useState(innerWidth < 768),
    [zoom, setZoom] = useState<number>(),
    [fit, setFit] = useState(1)
  const [index, step] = useState(0),
    [playing, play] = useState(false)
  const [open, expand] = useState(false),
    [task, setTask] = useState(SAMPLE_TASKS[0].text),
    [scenario, setScenario] = useState(NO_SCENARIO)
  const viewport = useRef<HTMLDivElement>(null)
  const current = run?.steps[index],
    last = index + 1 === (run?.steps.length ?? 0)
  const visible = show || !!run?.usedFallback
  const width = visible ? graph.width : 736,
    height = graph.height + 40,
    scale = zoom === 0 ? fit : (zoom ?? Math.max(0.91, fit))
  useEffect(() => {
    const el = viewport.current!
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() =>
      setFit(Math.max(0.32, Math.min(1.35, (el.clientWidth - 16) / width, (el.clientHeight - 12) / height))),
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [width, height])
  useEffect(() => {
    if (hidden || !run || !playing || last) return
    const id = setTimeout(() => step((i) => i + 1), 1800)
    return () => clearTimeout(id)
  }, [hidden, playing, last, index, run])
  useEffect(() => {
    if (!hidden && innerWidth >= 768 && current?.nodeId)
      document.getElementById(current.nodeId)?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [hidden, current, list])
  function reset() {
    play(false)
    setRun(undefined)
    step(0)
  }
  function start() {
    const result = simulate(plan, task, scenario)
    if (innerWidth < 768)
      requestAnimationFrame(() => document.querySelector('.log')?.scrollIntoView?.({ block: 'nearest' }))
    setRun({ plan, result })
    step(0)
    play(true)
  }
  function node(n: GraphNode) {
    const title =
      n.kind === 'junction'
        ? 'Direct work'
        : n.kind === 'reviewer'
          ? 'Review'
          : n.kind === 'fallback'
            ? 'Fallback'
            : laneLabel(n.role)
    const pinWarning = plan.diagnostics.warnings.some(
      (w) =>
        w.roles.includes(n.role) &&
        w.code.startsWith('PIN_') &&
        n.kind !== 'reviewer' &&
        n.kind !== 'fallback',
    )
    const warn = pinWarning || !['assigned', 'direct-work', 'none'].includes(n.state)
    return (
      <button
        id={n.id}
        key={n.id}
        className={['node', n.kind, warn ? 'warn' : '', current?.nodeId === n.id ? 'active' : ''].join(' ')}
        aria-pressed={selected === n.id}
        title={laneLabel(n.role) + ' · ' + title + ' · ' + (n.route ? routeLabel(n.route) : n.state)}
        onClick={() => inspect(n)}
        style={list ? {} : { left: n.x, top: n.y, width: n.width, height: n.height }}
      >
        <span>
          {list && n.kind !== 'specialist' ? laneLabel(n.role) + ' / ' : ''}
          {title}
          {n.pinned && <Pin aria-label="Pinned" />}
          {warn && <TriangleAlert role="img" aria-label={pinWarning ? 'Ineligible pin' : n.state} />}{' '}
          {n.extraCount > 0 && ' +' + n.extraCount}
        </span>
        <strong>
          {n.route
            ? modelLabel(n.route)
            : n.state === 'direct-work'
              ? 'Handled by orchestrator'
              : n.state === 'none'
                ? 'None available'
                : n.state}
        </strong>
        {n.route && (
          <small>
            <Glyph type={n.route.dispatch} />
            <b>{accessLabel(n.route)}</b>
          </small>
        )}
      </button>
    )
  }
  const nodes = graph.nodes.filter((n) => show || n.active || n.kind !== 'fallback')
  return (
    <main>
      <div className="toolbar">
        <button className="compact" onClick={configure}>
          <SlidersHorizontal />
          Configure
        </button>
        {!list && (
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
        <button aria-pressed={show} onClick={toggle}>
          <GitBranch />
          Show fallbacks
        </button>
        <button onClick={() => setList(!list)}>
          {list ? (
            <>
              <Network />
              Schematic
            </>
          ) : (
            <>
              <List />
              List view
            </>
          )}
        </button>
        <button onClick={matrix}>
          <Table2 />
          Review Matrix
        </button>
      </div>
      <div className="viewport" ref={viewport}>
        {list ? (
          <div className="list">
            {graph.lanes.map((l) => (
              <div key={l.role}>
                {nodes.filter((n) => n.role === l.role && n.kind !== 'junction').map(node)}
              </div>
            ))}
          </div>
        ) : (
          <div className="frame" style={{ width: width * scale, height: height * scale }}>
            <div className="sheet" style={{ width, height, transform: 'scale(' + scale + ')' }}>
              {graph.columns
                .filter((c) => visible || c.id !== 'fallbacks')
                .map((c, i) => (
                  <h4 key={c.id} style={{ left: c.x, width: c.width }}>
                    <i>0{i + 1}</i>
                    {c.label}
                  </h4>
                ))}
              <div className="diagram">
                <svg
                  width={width}
                  height={graph.height}
                  role="img"
                  aria-label="Routing connections between agents"
                >
                  <defs>
                    <marker
                      id="diamond"
                      markerUnits="userSpaceOnUse"
                      markerWidth="10"
                      markerHeight="10"
                      refX="10"
                      refY="5"
                      orient="auto"
                    >
                      <path fill="var(--review)" d="M0 5 5 0 10 5 5 10Z" />
                    </marker>
                  </defs>
                  {graph.edges
                    .filter(
                      (e) => e.visibility === 'default' || e.active || (show && e.kind !== 'fallback-review'),
                    )
                    .sort((a, b) => Number(current?.edgeId === a.id) - Number(current?.edgeId === b.id))
                    .map((e) => (
                      <path
                        key={e.id}
                        className={e.kind + (current?.edgeId === e.id ? ' trace' : '')}
                        markerEnd={e.kind.endsWith('review') ? 'url(#diamond)' : undefined}
                        d={e.path}
                        fill="none"
                      />
                    ))}
                </svg>
                {nodes.map(node)}
              </div>
            </div>
          </div>
        )}
      </div>
      <div className="legend">
        <Glyph type="native" />
        Native <Glyph type="external-cli" />
        External CLI <Glyph type="manual" />
        Manual <span /> <b />
        Primary <b className="jade" />
        Review <b className="orange" />
        Fallback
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
                className="row"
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
              <div className="chips">
                {(Object.keys(scenario) as (keyof typeof scenario)[]).map((k, i) => (
                  <label key={k}>
                    <input
                      type="checkbox"
                      checked={scenario[k]}
                      onChange={() => {
                        reset()
                        setScenario({ ...scenario, [k]: !scenario[k] })
                      }}
                    />
                    {['Primary unavailable', 'Quota exhausted', 'Sensitive input'][i]}
                  </label>
                ))}
              </div>
            </div>
            {run && (
              <div>
                <div className="chips">
                  <button disabled={last} onClick={() => play(!playing)}>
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
                    onClick={() => {
                      play(false)
                      step(index + 1)
                    }}
                  >
                    <StepForward />
                    Step
                  </button>
                  <button onClick={start}>
                    <RotateCcw />
                    Replay
                  </button>
                </div>
                <div className="log" aria-live="polite">
                  {run.steps
                    .slice(0, index + 1)
                    .reverse()
                    .map((t) => (
                      <p key={t.index}>
                        <strong>
                          {t.index}. {t.title}
                        </strong>{' '}
                        {t.askFirst && <b className="warning">Payment approval required · </b>}
                        {t.detail}
                      </p>
                    ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </main>
  )
}
