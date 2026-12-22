import { useCallback, useLayoutEffect, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import {
  BookOpen,
  CheckCircle2,
  GitBranch,
  Lamp,
  Link2,
  Plug,
  RotateCcw,
  ShieldCheck,
  TriangleAlert,
  Undo2,
  X,
} from 'lucide-react'
import { ACCESSES, customKey, CATALOG_DATE, DEFAULT_SELECTION, HARNESSES, MODELS, ROLE_BY_ID } from './catalog'
import { optimize, routeLabel, DISPATCH_LABEL } from './engine'
import { layoutGraph } from './graph'
import { clearSelection, initialSelection, saveSelection, encodeSelection } from './state'
import { Configure, Presets } from './Configure'
import { Inspector } from './Inspector'
import { optOutsOf, pendingOptOuts } from './optOuts'
import type { Playback } from './playback'
import { Schematic, type SchematicMode } from './Schematic'
import { Start } from './Start'
import { Studio } from './Studio'
import { useLight } from './hydraulic/lighting'
import type { UserSelection, AuthorRoleId, DiagnosticWarning } from './types'

const sources = [
  ...new Set([
    ...MODELS.flatMap((m) => [...m.evidence.facts.sources, ...m.evidence.ratings.sources]),
    ...ACCESSES.flatMap((a) => a.evidence.sources),
    ...HARNESSES.flatMap((h) => h.sources),
  ]),
]
const date = new Date(CATALOG_DATE + 'T00:00:00Z').toLocaleDateString('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
})
type Snapshot = { s: UserSelection; example: boolean }
type History = Snapshot & { shared: boolean; past: Snapshot[]; label: string }
function reducer(
  state: History,
  action: { load?: History; patch?: Partial<UserSelection>; label: string },
): History {
  if (action.load) return action.load
  const { past, s, example } = state
  const previous = past.at(-1)
  return {
    s: action.patch ? { ...s, ...action.patch } : (previous?.s ?? s),
    past: action.patch ? [...past.slice(-49), { s, example }] : past.slice(0, -1),
    shared: false,
    example: action.patch ? false : (previous?.example ?? example),
    label: action.label,
  }
}
function readLocation(): History {
  const initial = initialSelection(location.hash)
  const shared = initial.source === 'link'
  const local = shared ? initialSelection('') : null
  return {
    s: initial.selection,
    shared,
    past: local ? [{ s: local.selection, example: local.source === 'example' }] : [],
    example: initial.source === 'example',
    label: '',
  }
}
type View = 'start' | 'schematic' | 'export'
function landing(example: boolean): View {
  return example && !location.hash ? 'start' : 'schematic'
}
export type Remedy = { label: string; run: () => void; optOut?: boolean }
const invalidLink = 'Unable to open this link. Showing your saved or example setup.'
function Gauge({ count, total }: { count: number; total: number }) {
  return (
    <i className="gauge" aria-hidden="true">
      <i style={{ width: total ? (100 * count) / total + '%' : 0 }} />
    </i>
  )
}
export default function App() {
  const [{ s, past, label, example, shared }, dispatch] = useReducer(reducer, null, readLocation)
  const [view, setView] = useState(() => landing(example))
  const [draft, setDraft] = useState<UserSelection>()
  const schematicTab = useRef<HTMLButtonElement>(null)
  const starting = view === 'start'
  const studio = view === 'export'
  const [show, toggle] = useState(true),
    [drawer, configure] = useState(false),
    [dismissed, dismiss] = useState(false)
  const [selected, inspect] = useState<string>(),
    [modal, setModal] = useState(''),
    [toast, notify] = useState(location.hash && !shared ? invalidLink : '')
  const [width, setWidth] = useState(innerWidth)
  const [latest, setLatest] = useState<Playback>()
  const [modeOverride, setMode] = useState<SchematicMode>()
  const [light, toggleLight] = useLight()
  const mobile = width < 768
  const mode = modeOverride ?? (mobile ? 'list' : 'diagram')
  const overlay = width < 1280
  const dialog = useRef<HTMLDialogElement>(null)
  const [today] = useState(() => new Date().toISOString().slice(0, 10))
  const plan = useMemo(() => optimize(s, { today }), [s, today]),
    d = plan.diagnostics
  const {
    rolesCovered: coverage,
    independentReviewCount: review,
    fallbackCoverage: fallback,
    enforceableCount: auto,
    warnings,
  } = d
  // A run belongs to the plan it traced. Any change to the plan retires both at once.
  const playback = latest?.plan === plan ? latest : undefined
  const run = playback?.result
  const setPlayback = useCallback(
    (next?: Playback | ((old?: Playback) => Playback | undefined)) => setLatest(next),
    [],
  )
  const graph = useMemo(() => layoutGraph(plan, run), [plan, run])
  const active = graph.nodes.find((n) => n.id === selected)
  if (selected && !active) inspect(undefined)
  const manual = auto.byDispatch.manual
  useEffect(() => {
    function resize() {
      setWidth(innerWidth)
    }
    function load() {
      const next = readLocation()
      setDraft(undefined)
      setView(landing(next.example))
      leave()
      setModal('')
      dismiss(false)
      dispatch({ load: next, label: '' })
      notify(location.hash && !next.shared ? invalidLink : '')
    }
    window.addEventListener('resize', resize)
    window.addEventListener('hashchange', load)
    return () => {
      window.removeEventListener('resize', resize)
      window.removeEventListener('hashchange', load)
    }
  }, [])
  useEffect(() => {
    function escape(e: KeyboardEvent) {
      if (e.key !== 'Escape') return
      if (modal) setModal('')
      else leave()
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [modal])
  useLayoutEffect(() => {
    if (modal) dialog.current?.showModal()
    else if (dialog.current?.open) dialog.current.close()
  }, [modal])
  const panel = view !== 'schematic' ? null : active ? 'inspector' : drawer && overlay ? 'config' : null
  useEffect(() => {
    if (!panel) return
    const previous = document.activeElement
    const aside = document.querySelector<HTMLElement>('aside.' + panel)!
    aside.querySelector('button')?.focus()
    function trap(e: KeyboardEvent) {
      if (dialog.current?.open || !overlay || e.key !== 'Tab') return
      const controls = Array.from(
        aside.querySelectorAll<HTMLElement>('button:enabled,input:enabled,select:enabled,summary,a[href]'),
      ).filter((el) => el.getClientRects().length)
      const target = e.shiftKey ? controls.at(-1) : controls[0]
      if (
        !aside.contains(document.activeElement) ||
        document.activeElement === (e.shiftKey ? controls[0] : controls.at(-1))
      ) {
        e.preventDefault()
        target?.focus()
      }
    }
    window.addEventListener('keydown', trap)
    return () => {
      window.removeEventListener('keydown', trap)
      if (previous instanceof HTMLElement) previous.focus()
    }
  }, [panel, overlay, selected])
  useEffect(() => {
    if (!label) return
    if (location.hash) history.replaceState(null, '', location.pathname + location.search)
    const saved = example ? clearSelection() : saveSelection(s)
    const timer = setTimeout(
      () =>
        notify(
          label +
            ' · ' +
            coverage.count +
            '/' +
            coverage.total +
            ' roles covered' +
            (saved ? '' : ' · Storage unavailable'),
        ),
      0,
    )
    return () => clearTimeout(timer)
  }, [s, label, coverage, example])
  useEffect(() => {
    const timer = setTimeout(() => notify(''), 2600)
    return () => clearTimeout(timer)
  }, [toast])
  function update(patch: Partial<UserSelection>, label: string) {
    if (width < 1616 && !patch.pinnedRoutes && !patch.trainingOptOutIds) inspect(undefined)
    setDraft(undefined)
    dispatch({ patch, label })
  }
  function focusRole(role?: AuthorRoleId) {
    setView('schematic')
    if (mode === 'matrix') setMode(undefined)
    setModal('')
    const n = graph.nodes.find((n) => n.role === role && ['specialist', 'orchestrator'].includes(n.kind))
    if (n) {
      inspect(n.id)
    } else {
      inspect(undefined)
      configure(true)
    }
  }
  function openConfig() {
    inspect(undefined)
    configure(overlay)
  }
  function matrix() {
    setModal('')
    setView('schematic')
    leave()
    setMode('matrix')
  }
  function openOptOuts() {
    setModal('')
    setView('schematic')
    openConfig()
    requestAnimationFrame(() => {
      const section = document.getElementById('opt-outs')
      section?.focus()
      section?.scrollIntoView?.({ block: 'center' })
    })
  }
  function confirmOptOut(id: string) {
    const label = optOutsOf(s).find((a) => a.id === id)?.label ?? id
    update({ trainingOptOutIds: [...s.trainingOptOutIds, id] }, 'Confirmed opt-out for ' + label)
  }
  /** Direct actions for a warning, so a remedy is never only a sentence. */
  function remedies(w: DiagnosticWarning): Remedy[] {
    const actions: Remedy[] = []
    const byPrivacy = s.privacy === 'no-training' && ['ROLE_UNCOVERED', 'REVIEW_BLOCKED_BY_POLICY'].includes(w.code)
    if (byPrivacy || w.code === 'TRAINING_OPT_OUT_UNCONFIRMED') {
      for (const a of pendingOptOuts(s)) {
        const declared = s.customModels.some((m) => customKey(m.id) === a.id)
        actions.push({
          label: 'I already disabled training for ' + a.label + (declared ? ' (custom model)' : ''),
          run: () => confirmOptOut(a.id),
          optOut: true,
        })
      }
    }
    const role = w.roles.find((r) => r !== 'review')
    if (role) actions.push({ label: 'Open ' + ROLE_BY_ID[role].label, run: () => focusRole(role) })
    actions.push({
      label: 'Open Configure',
      run: () => {
        setView('schematic')
        openConfig()
      },
    })
    return actions
  }
  function flip() {
    setView('schematic')
    toggle(studio || !show)
    if (!studio && show && active?.kind === 'fallback' && !active.active) inspect(undefined)
  }
  function leave() {
    inspect(undefined)
    configure(false)
  }

  function openSchematic() {
    setView('schematic')
    schematicTab.current?.focus()
  }

  return (
    <>
      <header>
        <div className="brand">
          <svg viewBox="0 0 28 28" width="30" height="30" fill="none" strokeLinecap="round" aria-hidden="true">
            <path d="M2 21h11c8 0 8-7 1-8S7 5 15 5h11" stroke="var(--ink)" strokeWidth="8" />
            <path d="M2 21h11c8 0 8-7 1-8S7 5 15 5h11" stroke="url(#brand-dye)" strokeWidth="4" />
            <defs>
              <linearGradient id="brand-dye" x1="0" y1="1" x2="1" y2="0">
                <stop offset=".15" stopColor="#F0287D" />
                <stop offset=".5" stopColor="#16BF5C" />
                <stop offset=".85" stopColor="#3E7BFF" />
              </linearGradient>
            </defs>
          </svg>
          <span>Sluice</span>
        </div>
        {!starting && example && !dismissed && (
          <button className="example" onClick={() => dismiss(true)}>
            Example setup
            <X />
          </button>
        )}
        <nav aria-label="Views">
          <button aria-pressed={starting} onClick={() => setView('start')}>
            Start
          </button>
          <button ref={schematicTab} aria-pressed={view === 'schematic'} onClick={() => setView('schematic')}>
            Schematic
          </button>
          <button aria-pressed={studio} onClick={() => setView('export')}>
            Export
            {!starting && (
              <>
                <b className={d.status} />
                <small>{d.status === 'ready' ? 'Ready' : 'Draft'}</small>
              </>
            )}
          </button>
        </nav>
        <div className="actions" hidden={starting}>
          <Presets update={update} />
          <button
            aria-label="Share link"
            title="Copy link including custom model IDs"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(location.href.split('#')[0] + encodeSelection(s))
                notify('Share link copied')
              } catch {
                notify('Unable to copy link')
              }
            }}
          >
            <Link2 />
            <span>Share link</span>
          </button>
          <button
            aria-label="Undo"
            title="Undo"
            disabled={!past.length}
            onClick={() => {
              leave()
              setDraft(undefined)
              dispatch({ label: 'Undone' })
            }}
          >
            <Undo2 />
          </button>
          <button
            aria-label="Reset"
            title="Reset"
            onClick={() => update(DEFAULT_SELECTION, 'Example restored')}
          >
            <RotateCcw />
          </button>
        </div>
        <button
          className="lamp"
          aria-pressed={light === 'uv'}
          title={light === 'uv' ? 'Switch to daylight' : 'Switch to UV light'}
          onClick={toggleLight}
        >
          <Lamp />
          UV light
        </button>
      </header>
      {starting && (
        <Start
          selection={draft ?? (example ? { ...s, accessIds: [], harness: 'generic' } : s)}
          onChange={setDraft}
          light={light}
          example={example}
          shared={shared}
          explore={openSchematic}
          build={(selection) => {
            leave()
            if (draft || shared) update(selection, 'Orchestration built')
            openSchematic()
          }}
        />
      )}
      <div className="metrics" role="group" aria-label="Plan diagnostics" hidden={starting}>
        <button
          onClick={() =>
            coverage.missing.length
              ? focusRole(coverage.missing[0] as AuthorRoleId)
              : setModal('Role coverage')
          }
        >
          <CheckCircle2 />
          <b>
            {coverage.count}/{coverage.total}
          </b>
          <span>roles covered</span>
          <Gauge count={coverage.count} total={coverage.total} />
        </button>
        <button onClick={matrix}>
          <ShieldCheck />
          <b>{review.total ? review.count + '/' + review.total : '0'}</b>
          <span>{review.total ? 'families reviewed' : 'families to review'}</span>
          <Gauge count={review.count} total={review.total} />
        </button>
        <button onClick={flip}>
          <GitBranch />
          <b>
            {fallback.count}/{fallback.total}
          </b>
          <span>with fallbacks</span>
          <Gauge count={fallback.count} total={fallback.total} />
        </button>
        <button onClick={() => setModal('Dispatch')}>
          <Plug />
          <b>
            {auto.count}/{auto.total}
          </b>
          <span>{auto.total ? `automatic · ${manual} manual` : 'No assigned routes'}</span>
          <Gauge count={auto.count} total={auto.total} />
        </button>
        <button className={warnings.length ? 'warning' : ''} onClick={() => setModal('Warnings')}>
          <TriangleAlert />
          <span>
            {warnings.length} warning{warnings.length !== 1 ? 's' : ''}
          </span>
          <small>{d.status === 'draft' ? 'Blocks deployment' : warnings.length ? 'None blocking' : 'All clear'}</small>
        </button>
      </div>
      <div className="shared" role="status" hidden={starting}>
        {shared &&
          'Shared setup · Reconfirm training opt-outs and verify custom models before trusting them as local. Editing saves this setup. Undo restores yours.'}
        {draft && <div>Start changes are pending. Build in Start to apply them. Editing this plan discards them.</div>}
      </div>
      {studio && <Studio plan={plan} light={light} remedies={remedies} />}
      <div
        hidden={view !== 'schematic'}
        className={'work' + (active ? ' inspecting' : '') + (drawer ? ' configuring' : '')}
      >
        {(drawer || active) && <button aria-label="Dismiss panel" className="scrim" onClick={leave} />}
        <Configure modal={overlay && drawer} s={s} update={update} close={leave} />
        <Schematic
          mobile={mobile}
          light={light}
          mode={mode}
          setMode={setMode}
          graph={graph}
          playback={playback}
          setPlayback={setPlayback}
          hidden={view !== 'schematic'}
          plan={plan}
          inspect={(n) => {
            configure(false)
            inspect(n.id)
          }}
          selected={active?.id}
          show={show}
          toggle={flip}
          configure={openConfig}
        />
        {active && (
          <Inspector
            modal={overlay}
            key={active.id}
            n={active}
            plan={plan}
            run={run}
            update={update}
            confirmOptOut={confirmOptOut}
            openCatalog={() => setModal('Catalog methodology & sources')}
            close={leave}
          />
        )}
      </div>
      <footer hidden={starting}>
        <button onClick={() => setModal('Catalog methodology & sources')}>
          <BookOpen />
          Catalog · {date}
          {warnings.some((w) => w.code === 'CATALOG_STALE') && (
            <span className="warning">May be outdated</span>
          )}
        </button>
        <span>Local routing preview · No model calls</span>
      </footer>
      <output aria-live="polite">{toast}</output>
      <dialog role="dialog" aria-modal="true" ref={dialog} onCancel={() => setModal('')} aria-label={modal}>
        <div className="row">
          <h2>{modal}</h2>
          <button aria-label="Close" onClick={() => setModal('')}>
            <X />
          </button>
        </div>
        {modal === 'Warnings' &&
          (warnings.length ? (
            warnings.map((w, i) => (
              <button
                className="issue"
                key={i}
                onClick={() => {
                  if (w.code === 'CATALOG_STALE') setModal('Catalog methodology & sources')
                  else if (w.code === 'TRAINING_OPT_OUT_UNCONFIRMED') openOptOuts()
                  else if (w.roles[0] === 'review') matrix()
                  else focusRole(w.roles[0])
                }}
              >
                {w.message}
                <small>{w.remedy}</small>
              </button>
            ))
          ) : (
            <p>No warnings.</p>
          ))}
        {(modal === 'Dispatch' || modal === 'Role coverage') &&
          plan.assignments.map((a) => (
            <button className="issue" key={a.role} onClick={() => focusRole(a.role)}>
              {ROLE_BY_ID[a.role].label} · {DISPATCH_LABEL[a.primary.dispatch]}
              <small>{routeLabel(a.primary)}</small>
            </button>
          ))}
        {modal === 'Catalog methodology & sources' && (
          <>
            <p>
              Verified {date}. Sluice filters routes by access, privacy, budget and context, then weighs
              capability ratings by role and goal. It considers quota pools and cost across the team.
            </p>
            <p>
              {MODELS[0].evidence.ratings.note} Confidence and verification dates appear in each model
              inspector.
            </p>
            {sources.map((url) => (
              <p key={url}>
                <a href={url} target="_blank" rel="noreferrer">
                  {url}
                </a>
              </p>
            ))}
          </>
        )}
      </dialog>
    </>
  )
}
