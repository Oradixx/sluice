import { useCallback, useLayoutEffect, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react'
import {
  ArrowDown,
  BookOpen,
  Lamp,
  Link2,
  RotateCcw,
  TriangleAlert,
  Undo2,
  X,
} from 'lucide-react'
import { ACCESSES, customKey, CATALOG_DATE, DEFAULT_SELECTION, HARNESSES, MODELS, ROLE_BY_ID } from './catalog'
import { normalizeSelection, optimize, routeLabel, DISPATCH_LABEL } from './engine'
import { layoutGraph } from './graph'
import { clearSelection, initialSelection, saveSelection, encodeSelection } from './state'
import { ConfigureChips, ConfigurePanel, type PanelId } from './Configure'
import { Inspector, ReviewInspector } from './Inspector'
import { optOutsOf, pendingOptOuts } from './optOuts'
import type { Playback } from './playback'
import { Schematic, type SchematicMode } from './Schematic'
import { Start } from './Start'
import { Studio } from './Studio'
import { basinFamily, WIDE } from './hydraulic/geometry'
import { useLight } from './hydraulic/lighting'
import type { UserSelection, AuthorRoleId, DiagnosticWarning, PrivacyMode } from './types'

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
  action: { load?: History; patch?: Partial<UserSelection>; example?: boolean; label: string },
): History {
  if (action.load) return action.load
  const { past, s, example } = state
  const previous = past.at(-1)
  return {
    // Normalized here too, so removing an access forgets its opt-out at once.
    s: action.patch ? normalizeSelection({ ...s, ...action.patch }) : (previous?.s ?? s),
    past: action.patch ? [...past.slice(-49), { s, example }] : past.slice(0, -1),
    shared: false,
    example: action.patch ? !!action.example : (previous?.example ?? example),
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
const DRAWER = 404
/** One measured fact and its denominator. `extra` gives way first when the table is narrow. */
function Gauge({ value, total, label, compact, name, warn, onClick }: { value: number; total?: number; label: ReactNode; compact?: string; name: string; warn?: boolean; onClick: () => void }) {
  return (
    <button className={warn ? 'warning' : ''} aria-label={name} onClick={onClick}>
      <b>
        {value}
        {total !== undefined && <span>/{total}</span>}
        {warn && <TriangleAlert />}
      </b>
      <small className={compact ? 'expanded' : undefined}>{label}</small>
      {compact && <small className="compact">{compact}</small>}
    </button>
  )
}
export default function App() {
  const [{ s, past, label, example, shared }, dispatch] = useReducer(reducer, null, readLocation)
  const [view, setView] = useState(() => landing(example))
  const [draft, setDraft] = useState<{ selection: UserSelection; replaced?: PrivacyMode | undefined }>()
  const schematicTab = useRef<HTMLButtonElement>(null)
  const starting = view === 'start'
  const studio = view === 'export'
  const [show, toggle] = useState(true),
    [panel, configure] = useState<PanelId>(),
    [query, search] = useState(''),
    [simulating, setSimulating] = useState(false),
    [dismissed, dismiss] = useState(false)
  const [selected, inspect] = useState<string>(),
    [modal, setModal] = useState(''),
    [toast, notify] = useState(location.hash && !shared ? invalidLink : '')
  const [width, setWidth] = useState(innerWidth)
  const [latest, setLatest] = useState<Playback>()
  const [offscreenReviews, setOffscreenReviews] = useState(0)
  const [mode, changeMode] = useState<SchematicMode>('routes')
  const [light, toggleLight] = useLight()
  const overlay = width < 1400
  // The stack is wide: it moves the table aside whenever two tiers still fit beside it.
  const docked = panel === 'stack' && width - DRAWER >= WIDE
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
  const reviewed = selected ? basinFamily(selected) : undefined
  // A run can bring in an author family that the plan never reviews.
  const inspecting =
    !!active || (!!reviewed && (plan.review.some((r) => r.authorFamily === reviewed) || run?.author?.family === reviewed))
  if (selected && !inspecting) inspect(undefined)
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
      if (modal) return setModal('')
      // Wherever the focus went since, Escape gives it back to the opener, if that is still on screen.
      const opener = document.getElementById(panel ? 'chip-' + panel : (selected ?? ''))
      if (!opener?.closest('[hidden]')) opener?.focus()
      leave()
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [modal, panel, selected])
  useLayoutEffect(() => {
    if (modal) dialog.current?.showModal()
    else if (dialog.current?.open) dialog.current.close()
  }, [modal])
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
    setDraft(undefined)
    dispatch({ patch, label })
  }
  function focusRole(role?: AuthorRoleId) {
    setView('schematic')
    setMode('routes')
    setModal('')
    const n = graph.nodes.find((n) => n.role === role && ['specialist', 'orchestrator'].includes(n.kind))
    if (n) {
      configure(undefined)
      inspect(n.id)
    } else openConfig('stack')
  }
  function openConfig(id?: PanelId) {
    inspect(undefined)
    configure(id)
  }
  function setMode(next: SchematicMode) {
    if (mode !== next) inspect(undefined)
    changeMode(next)
  }
  function matrix() {
    setModal('')
    setView('schematic')
    leave()
    setMode('reviews')
  }
  function openOptOuts() {
    setModal('')
    setView('schematic')
    openConfig('limits')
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
    const settings = byPrivacy || w.code === 'TRAINING_OPT_OUT_UNCONFIRMED' ? 'limits' : 'stack'
    actions.push({
      label: settings === 'limits' ? 'Open Limits' : 'Open Stack',
      run: () => {
        setView('schematic')
        openConfig(settings)
      },
    })
    return actions
  }
  function flip() {
    toggle(!show)
    if (show && active?.kind === 'fallback' && !active.active) inspect(undefined)
  }
  function backups() {
    if (mode === 'routes') return flip()
    setMode('routes')
    toggle(true)
  }
  /** Without its controls a run would leave the table drained for no visible reason. */
  function simulator(open: boolean) {
    setSimulating(open)
    if (open) configure(undefined)
    else setPlayback(undefined)
  }
  function leave() {
    inspect(undefined)
    configure(undefined)
  }
  const gauges = (
    <div className="gauges" role="group" aria-label="Plan diagnostics">
      <div>
        <Gauge
          value={coverage.count}
          total={coverage.total}
          name={`${coverage.count}/${coverage.total} roles covered`}
          label={<>Roles<span> covered</span></>}
          onClick={() => (coverage.missing.length ? focusRole(coverage.missing[0] as AuthorRoleId) : setModal('Role coverage'))}
        />
        <Gauge
          value={review.count}
          total={review.total}
          name={review.total ? `${review.count}/${review.total} families reviewed` : '0 families to review'}
          label={<><span>Families </span>{review.total ? 'reviewed' : 'to review'}</>}
          onClick={matrix}
        />
        <Gauge
          value={fallback.count}
          total={fallback.total}
          name={`${fallback.count}/${fallback.total} roles with a backup quota`}
          label="Backup quotas"
          compact="Backups"
          onClick={backups}
        />
      </div>
      <div>
        <Gauge
          value={auto.count}
          total={auto.total}
          name={auto.total ? `${auto.count}/${auto.total} automatic, ${manual} manual` : '0/0 No assigned routes'}
          label={auto.total ? <>Automatic<span>, {manual} manual</span></> : 'No assigned routes'}
          compact={auto.total ? 'Auto' : 'No routes'}
          onClick={() => setModal('Dispatch')}
        />
        <Gauge
          value={warnings.length}
          warn={warnings.length > 0}
          name={`${warnings.length} warning${warnings.length === 1 ? '' : 's'}${d.status === 'draft' ? ', blocks deployment' : ''}`}
          label={
            d.status === 'draft' ? (
              <>Blocks<span> deployment</span></>
            ) : warnings.length ? (
              <>Warning{warnings.length > 1 && 's'}<span> to review</span></>
            ) : (
              'All clear'
            )
          }
          onClick={() => setModal('Warnings')}
        />
      </div>
    </div>
  )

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
          <button
            className="iconButton"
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
          </button>
          <button
            className="iconButton"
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
            className="iconButton"
            aria-label="Reset"
            title="Reset"
            onClick={() => {
              leave()
              setDraft(undefined)
              dispatch({ patch: DEFAULT_SELECTION, example: true, label: 'Example restored' })
            }}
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
          <span>UV light</span>
        </button>
      </header>
      {starting && (
        <Start
          selection={draft?.selection ?? (example ? { ...s, accessIds: [], harness: 'generic' } : s)}
          replaced={draft?.replaced}
          onChange={(next, replaced) => setDraft({ selection: normalizeSelection(next), replaced })}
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
      <div className="shared" role="status" hidden={starting}>
        {shared &&
          'Shared setup · Reconfirm training opt-outs and verify custom models before trusting them as local. Editing saves this setup. Undo restores yours.'}
        {draft && <div>Start changes are pending. Build in Start to apply them. Editing this plan discards them.</div>}
      </div>
      {studio && <Studio plan={plan} light={light} remedies={remedies} />}
      <div hidden={view !== 'schematic'} className="work">
        <div className="strip">
          <ConfigureChips s={s} panel={panel} open={openConfig} />
          <div className="modes">
            <div className="segments" role="group" aria-label="Schematic layout">
              <button aria-pressed={mode === 'routes'} onClick={() => setMode('routes')}>
                Routes
              </button>
              <button aria-pressed={mode === 'reviews'} onClick={() => setMode('reviews')}>
                Reviews
              </button>
            </div>
            <button className="switch" role="switch" aria-checked={show} aria-hidden={mode === 'reviews'} disabled={mode === 'reviews'} onClick={flip}>
              <i />
              Backups
            </button>
            <button className="primary" aria-expanded={simulating} onClick={() => simulator(!simulating)}>
              {simulating ? 'Close simulator' : 'Simulate a task'}
            </button>
          </div>
        </div>
        <div className={'stage' + (docked ? ' shifted' : '')}>
          {((panel && !docked) || (inspecting && overlay)) && (
            <button aria-label="Dismiss panel" tabIndex={-1} className={'scrim' + (panel ? ' clear' : '')} onClick={leave} />
          )}
          {panel && view === 'schematic' && (
            <ConfigurePanel
              key={panel}
              panel={panel}
              width={width}
              docked={docked}
              close={leave}
              query={query}
              search={search}
              s={s}
              update={update}
            />
          )}
          <Schematic
            light={light}
            mode={mode}
            setMode={setMode}
            graph={graph}
            playback={playback}
            setPlayback={setPlayback}
            hidden={view !== 'schematic'}
            plan={plan}
            inspect={(id) => {
              configure(undefined)
              inspect(id)
            }}
            selected={inspecting ? selected : undefined}
            show={show}
            simulating={simulating}
            setSimulating={simulator}
            gauges={gauges}
            onReviewOverflow={setOffscreenReviews}
            renderReviewInspector={(tracedBasin) => view === 'schematic' && inspecting && reviewed && (
              <ReviewInspector
                key={selected}
                family={reviewed}
                returnTo={selected}
                matrix={mode === 'reviews'}
                traced={selected === tracedBasin}
                modal={overlay}
                plan={plan}
                run={run}
                inspect={focusRole}
                openCatalog={() => setModal('Catalog methodology & sources')}
                close={leave}
              />
            )}
          />
          {view === 'schematic' && active && (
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
      </div>
      <footer hidden={starting}>
        <button onClick={() => setModal('Catalog methodology & sources')}>
          <BookOpen />
          Catalog · {date}
          {warnings.some((w) => w.code === 'CATALOG_STALE') && (
            <span className="warning">May be outdated</span>
          )}
        </button>
        {view === 'schematic' && mode === 'routes' && (offscreenReviews ? (
          <button className="review-jump" onClick={() => {
            const first = document.querySelector<HTMLButtonElement>('.table .node.reviewer')
            first?.focus({ preventScroll: true })
            first?.scrollIntoView({ block: 'start' })
          }}>
            {offscreenReviews} review basin{offscreenReviews === 1 ? '' : 's'}
            <ArrowDown aria-hidden="true" />
          </button>
        ) : <span className="hint">Select a basin to inspect · Close a gate to simulate failure</span>)}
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
