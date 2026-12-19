import { useEffect, useMemo, useReducer, useRef, useState } from 'react'
import {
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  GitBranch,
  Link2,
  Plug,
  RotateCcw,
  ShieldCheck,
  TriangleAlert,
  Undo2,
  X,
} from 'lucide-react'
import { ACCESSES, CATALOG_DATE, DEFAULT_SELECTION, HARNESSES, MODELS, ROLE_BY_ID } from './catalog'
import { optimize, familyLabel, routeLabel, DISPATCH_LABEL } from './engine'
import { layoutGraph } from './graph'
import { initialSelection, saveSelection, encodeSelection } from './state'
import { Configure, Presets } from './Configure'
import { Inspector } from './Inspector'
import { Schematic } from './Schematic'
import { Studio } from './Studio'
import type { UserSelection, GraphNode, AuthorRoleId } from './types'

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
type History = { s: UserSelection; past: UserSelection[]; example: boolean; label: string }
function reducer(state: History, action: { patch?: Partial<UserSelection>; label: string }): History {
  const { past, s } = state
  return {
    s: action.patch ? { ...s, ...action.patch } : (past.at(-1) ?? s),
    past: action.patch ? [...past.slice(-49), s] : past.slice(0, -1),
    example: false,
    label: action.label,
  }
}
export default function App() {
  const [{ s, past, label, example }, dispatch] = useReducer(reducer, null, () => {
    const initial = initialSelection(window.location.hash)
    return { s: initial.selection, past: [], example: initial.source === 'example', label: '' }
  })
  const [studio, exporting] = useState(false),
    [show, toggle] = useState(true),
    [drawer, configure] = useState(false),
    [dismissed, dismiss] = useState(false)
  const [selected, inspect] = useState<GraphNode>(),
    [modal, setModal] = useState(''),
    [toast, notify] = useState('')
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
  const manual = auto.byDispatch.manual
  useEffect(() => {
    if (modal) dialog.current?.showModal()
    else if (dialog.current?.open) dialog.current.close()
  }, [modal])
  useEffect(() => {
    if (!label) return
    if (location.hash) history.replaceState(null, '', location.pathname + location.search)
    const saved = saveSelection(s)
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
  }, [s, label, coverage])
  useEffect(() => {
    const timer = setTimeout(() => notify(''), 2600)
    return () => clearTimeout(timer)
  }, [toast])
  function update(patch: Partial<UserSelection>, label: string) {
    if (!patch.pinnedRoutes || patch.v) inspect(undefined)
    else if (selected)
      inspect(layoutGraph(optimize({ ...s, ...patch }, { today })).nodes.find((n) => n.id === selected.id))
    dispatch({ patch, label })
  }
  function focusRole(role?: AuthorRoleId) {
    exporting(false)
    setModal('')
    const n = layoutGraph(plan).nodes.find(
      (n) => n.role === role && ['specialist', 'orchestrator'].includes(n.kind),
    )
    if (n) {
      inspect(n)
      requestAnimationFrame(() => document.getElementById(n.id)?.focus())
    } else {
      inspect(undefined)
      configure(true)
    }
  }
  function openConfig() {
    inspect(undefined)
    configure(true)
  }
  function matrix() {
    setModal('Review Matrix')
  }
  function flip() {
    exporting(false)
    toggle(!show)
    if (active?.kind === 'fallback') inspect(undefined)
  }
  function leave() {
    inspect(undefined)
    configure(false)
  }
  const active = selected
  return (
    <>
      <header>
        <div className="brand">
          <img src="/favicon.svg" alt="" />
          Sluice
        </div>
        {example && !dismissed && (
          <button className="example" onClick={() => dismiss(true)}>
            Example setup
            <X />
          </button>
        )}
        <nav>
          <button aria-pressed={!studio} onClick={() => exporting(false)}>
            Workspace
          </button>
          <button aria-pressed={studio} onClick={() => exporting(true)}>
            <b className={d.status} />
            Export Studio
          </button>
        </nav>
        <div className="actions">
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
              dispatch({ label: 'Undone' })
            }}
          >
            <Undo2 />
          </button>
          <button aria-label="Reset" title="Reset" onClick={() => update(DEFAULT_SELECTION, 'Example restored')}>
            <RotateCcw />
          </button>
          <button className="primary" onClick={() => exporting(true)}>
            Export
            <ArrowUpRight />
          </button>
        </div>
      </header>
      <div className="metrics">
        <button
          onClick={() =>
            coverage.missing.length ? focusRole(coverage.missing[0] as AuthorRoleId) : setModal('Role coverage')
          }
        >
          <CheckCircle2 />
          <b>
            {coverage.count}/{coverage.total}
          </b>{' '}
          roles covered
        </button>
        <button onClick={matrix}>
          <ShieldCheck />
          <b>
            {review.count}/{review.total}
          </b>{' '}
          families reviewed
        </button>
        <button onClick={flip}>
          <GitBranch />
          <b>
            {fallback.count}/{fallback.total}
          </b>{' '}
          with fallbacks
        </button>
        <button onClick={() => setModal('Dispatch')}>
          <Plug />
          <b>
            {auto.count}/{auto.total}
          </b>{' '}
          automatic{manual > 0 && ' · ' + manual + ' manual'}
        </button>
        <button className={warnings.length ? 'warning' : ''} onClick={() => setModal('Warnings')}>
          <TriangleAlert />
          {warnings.length} warning{warnings.length !== 1 ? 's' : ''}
        </button>
      </div>
      {studio ? (
        <Studio plan={plan} />
      ) : (
        <div
          className={'work' + (active ? ' inspecting' : '') + (drawer ? ' configuring' : '')}
          onKeyDown={(e) => {
            if (e.key === 'Escape') leave()
          }}
        >
          {(drawer || active) && <button aria-label="Dismiss panel" className="scrim" onClick={leave} />}
          <Configure s={s} update={update} close={leave} />
          <Schematic
            plan={plan}
            inspect={(n) => {
              configure(false)
              inspect(n)
            }}
            selected={active?.id}
            show={show}
            toggle={flip}
            configure={openConfig}
            matrix={matrix}
          />
          {active && <Inspector key={active.id} n={active} plan={plan} update={update} close={leave} />}
        </div>
      )}
      <footer>
        <button onClick={() => setModal('Catalog methodology & sources')}>
          <BookOpen />
          Catalog · {date}
          {warnings.some((w) => w.code === 'CATALOG_STALE') && <span className="warning">May be outdated</span>}
        </button>
        <span>Local routing preview · No model calls</span>
      </footer>
      {toast && <output>{toast}</output>}
      <dialog ref={dialog} onCancel={() => setModal('')} aria-label={modal}>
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
        {modal === 'Review Matrix' &&
          (plan.review.length ? (
            plan.review.map((r) => (
              <article key={r.authorFamily}>
                <h3>
                  {familyLabel(r.authorFamily)} · {r.status}
                </h3>
                <p>{r.roles.map((id) => ROLE_BY_ID[id].label).join(', ')}</p>
                {r.reviewers.map((t) => (
                  <p key={t.id}>{routeLabel(t)}</p>
                ))}
              </article>
            ))
          ) : (
            <p>No assigned families to review.</p>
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
              Verified {date}. Sluice filters routes by access, privacy, budget and context, then weighs capability
              ratings by role and goal. It considers quota pools and cost across the team.
            </p>
            <p>
              {MODELS[0].evidence.ratings.note} Confidence and verification dates appear in each model inspector.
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
