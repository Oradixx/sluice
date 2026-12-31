import { useEffect, useRef, type CSSProperties } from 'react'
import { Pause, Play, RotateCcw, StepForward, X } from 'lucide-react'
import { routeLabel } from './engine'
import { SAMPLE_TASKS } from './simulator'
import { DYES } from './hydraulic/dyes'
import { isCustomTask, type Playback } from './playback'
import type { AuthorRoleId, SimulationScenario } from './types'

const SCENARIOS: [keyof SimulationScenario, string][] = [
  ['primaryUnavailable', 'Primary unavailable'],
  ['quotaExhausted', 'Quota exhausted'],
  ['sensitiveInput', 'Sensitive input'],
  ['reviewRequested', 'Review requested'],
]

type Props = {
  hidden: boolean
  task: string
  setTask: (task: string) => void
  roles: [AuthorRoleId, string][]
  work: AuthorRoleId | undefined
  setWork: (role: AuthorRoleId | undefined) => void
  scenario: SimulationScenario
  setScenario: (scenario: SimulationScenario) => void
  playback?: Playback | undefined
  setPlayback: (next?: Playback) => void
  start: () => void
  close: () => void
}
/** Follows one task through the plan. It keeps its own height, so it never covers the table. */
export function TaskBar({ hidden, task, setTask, roles, work, setWork, scenario, setScenario, playback, setPlayback, start, close }: Props) {
  const log = useRef<HTMLOListElement>(null)
  const steps = playback?.result.steps ?? []
  const index = playback?.index ?? 0
  const current = playback && steps[index]
  const gate = index === 0 && playback?.gate
  const backup = gate ? steps.find((step) => step.kind === 'reroute') : undefined
  const last = index + 1 >= steps.length
  const playing = !!playback?.playing && !last
  useEffect(() => {
    const el = log.current
    if (hidden || !el) return
    const follow = () => (el.scrollTop = el.scrollHeight)
    follow()
    // Opening the inspector narrows the log, and its text wraps onto more lines.
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(follow)
    observer.observe(el)
    return () => observer.disconnect()
  }, [hidden, current])
  const go = (to: number) => playback && setPlayback({ ...playback, playing: false, index: Math.min(to, steps.length - 1) })
  return (
    <section className="simulator" aria-label="Task simulator">
      <form
        className="setup"
        onSubmit={(e) => {
          e.preventDefault()
          start()
        }}
      >
        <h2>Task simulator</h2>
        <p>Routing preview: no model calls or credits used.</p>
        <div className="picks">
          <select
            aria-label="Sample task"
            value={SAMPLE_TASKS.some((t) => t.text === task) ? task : ''}
            onChange={(e) => {
              setTask(e.target.value)
              setWork(undefined)
            }}
          >
            {SAMPLE_TASKS.map((t) => (
              <option key={t.id} value={t.text}>
                {t.label}
              </option>
            ))}
            {(isCustomTask(task) || !task.trim()) && <option value="">Your own task</option>}
          </select>
          <select
            aria-label="Type of work"
            value={work ?? ''}
            onChange={(e) => setWork((e.target.value || undefined) as AuthorRoleId | undefined)}
          >
            <option value="">Auto-detect work</option>
            {roles.map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <textarea aria-label="Task" placeholder="Describe a task" rows={2} value={task} onChange={(e) => setTask(e.target.value)} />
        <div className="flags">
          {SCENARIOS.map(([k, label]) => (
            <label key={k}>
              <input type="checkbox" checked={scenario[k]} onChange={() => setScenario({ ...scenario, [k]: !scenario[k] })} />
              {label}
            </label>
          ))}
        </div>
      </form>
      <div className="now">
        <button className="iconButton" aria-label="Close task simulator" onClick={close}>
          <X />
        </button>
        <div className="steps" role="group" aria-label="Simulation steps">
          {steps.map((step, i) => (
            <button
              key={step.index}
              className={i <= index ? 'on' : ''}
              style={{ '--dye': step.route ? DYES[step.route.family].dye : 'var(--ink)' } as CSSProperties}
              aria-label={`Go to step ${i + 1}`}
              aria-current={i === index ? 'step' : undefined}
              title={i <= index ? step.title : undefined}
              onClick={() => go(i)}
            />
          ))}
        </div>
        <div className={'moment' + (current?.kind === 'blocked' ? ' blocked' : '')}>
          <h3>{gate ? `${gate} · Primary unavailable` : current?.title ?? 'Pick a task and follow it'}</h3>
          {current?.askFirst && <b className="badge ask">{gate ? 'Orchestrator asks before paying' : 'Asks before paying'}</b>}
          <p>
            {backup?.route ? (
              <>Backup · {routeLabel(backup.route)} {backup.askFirst && <b className="badge ask">Backup asks before paying</b>}</>
            ) : current
              ? current.detail
              : 'The dye shows which family is working. Close a gate on the table to see who takes over.'}
          </p>
        </div>
        <div className="controls">
          <button className="primary" disabled={!task.trim()} onClick={start}>
            {playback ? <RotateCcw /> : <Play />}
            {playback ? 'Replay' : 'Simulate'}
          </button>
          {playback && (
            <>
              <button disabled={last} onClick={() => setPlayback({ ...playback, playing: !playing })}>
                {playing ? <Pause /> : <Play />}
                {playing ? 'Pause' : 'Play'}
              </button>
              <button disabled={last} onClick={() => go(index + 1)}>
                <StepForward />
                Step
              </button>
              <small className="progress">
                {index + 1} of {steps.length}
              </small>
            </>
          )}
        </div>
      </div>
      <div className="trace">
        <h2>Trace</h2>
        <ol ref={log} className="log" aria-live="polite" aria-label="Simulation trace" tabIndex={0}>
          {!playback && <li className="empty">Nothing yet</li>}
          {steps.slice(0, playback ? index + 1 : 0).map((t) => (
            <li key={t.index} className={t.kind} aria-current={t === current ? 'step' : undefined}>
              <strong>{t.title}</strong> {t.askFirst && <b className="badge ask">Payment approval required</b>}
              <span>{t.detail}</span>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}
