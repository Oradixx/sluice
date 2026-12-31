import { useRef, type CSSProperties, type ReactNode } from 'react'
import { X, Pin, ShieldCheck } from 'lucide-react'
import { ROLE_BY_ID, MODEL_BY_ID, dispatchRule, customModel } from './catalog'
import {
  routeLabel,
  asksFirst,
  effortOn,
  explainEffect,
  explainExclusion,
  explainReason,
  explainTradeOff,
  DISPATCH_LABEL,
  modelLabel,
  accessLabel,
  familyLabel,
} from './engine'
import { FamilyMark } from './FamilyMark'
import { ORCHESTRATOR_NODE } from './graph'
import { DYES } from './hydraulic/dyes'
import { reviewBasin } from './hydraulic/geometry'
import { pendingOptOuts } from './optOuts'
import { primaryOutage } from './playback'
import { useFocusTrap } from './useFocusTrap'
import type { ConfigProps } from './Configure'
import type { AuthorRoleId, Effort, Family, GraphNode, OrchestrationPlan, ReviewMatrixEntry, Route, SimulationResult } from './types'

const KIND: Record<GraphNode['kind'], string> = {
  orchestrator: 'Orchestrator route',
  junction: 'Direct work',
  specialist: 'Primary route',
  reviewer: 'Reviewer',
  fallback: 'Fallback route',
}

/** Raised stone with the family's dye on top. Closing it returns to the basin it describes. */
function Panel({
  basin,
  modal,
  title,
  kind,
  route,
  effort,
  close,
  children,
}: {
  basin: string
  modal: boolean
  title: string
  kind: string
  route: Route | null | undefined
  effort?: Effort | null | undefined
  close: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLElement>(null)
  useFocusTrap(ref, basin, modal)
  return (
    <aside
      ref={ref}
      className="inspector"
      role={modal ? 'dialog' : undefined}
      aria-modal={modal || undefined}
      aria-label="Route inspector"
    >
      <div
        className={'inspector-head' + (route ? '' : ' dry')}
        style={route ? ({ '--fill': DYES[route.family].fill } as CSSProperties) : undefined}
      >
        <div className="row">
          <h2>{title}</h2>
          <button className="iconButton" aria-label="Close inspector" onClick={close}>
            <X />
          </button>
        </div>
        <span className="kind">{kind}</span>
        {route ? (
          <>
            <strong className="headline">{modelLabel(route)}</strong>
            <p>
              {familyLabel(route.family)} · {accessLabel(route)}
              {effort && ` · ${effort} effort`}
            </p>
            <code>{route.nativeId}</code>
          </>
        ) : (
          <strong className="headline">No route</strong>
        )}
      </div>
      {children}
    </aside>
  )
}

function Evidence({ route, plan, openCatalog }: { route: Route | null | undefined; plan: OrchestrationPlan; openCatalog: () => void }) {
  const model =
    route &&
    (MODEL_BY_ID.get(route.modelId) ?? plan.selection.customModels.map(customModel).find((m) => m.id === route.modelId))
  if (!model) return null
  return (
    <section>
      <h3>Catalog evidence</h3>
      {(['facts', 'ratings'] as const).map((k) => {
        const e = model.evidence[k]
        return (
          <p key={k} className="evidence">
            <span>{k === 'facts' ? 'Facts' : 'Editorial ratings'}</span>
            <span className="meter" role="img" aria-label={e.confidence + ' confidence'}>
              {[0, 1, 2].map((j) => (
                <b key={j} className={j < { low: 1, medium: 2, high: 3 }[e.confidence] ? 'filled' : ''} />
              ))}
            </span>
            <span>
              {e.confidence} · {e.asOf}
            </span>
          </p>
        )
      })}
      <button className="link" onClick={openCatalog}>
        Catalog methodology
      </button>
    </section>
  )
}

const Named = ({ route }: { route: Route }) => (
  <p className="route">
    <FamilyMark family={route.family} />
    <span>{routeLabel(route)}</span>
  </p>
)

const REVIEW_STATUS: Record<ReviewMatrixEntry['status'], string> = {
  independent: 'Another family checks this work.',
  'same-family': 'Only another model of this family can review. Use a fresh context.',
  blocked: 'Another family is in your stack, but your limits exclude it.',
  none: 'Nothing in your stack can review this work.',
}

/** All basins of a family open the same review details. */
export function ReviewInspector({
  family,
  returnTo,
  matrix,
  traced,
  modal,
  plan,
  run,
  close,
  inspect,
  openCatalog,
}: {
  family: Family
  /** The clicked basin, when it is a repeat of the family's first one. */
  returnTo?: string | undefined
  matrix: boolean
  traced: boolean
  modal: boolean
  plan: OrchestrationPlan
  run?: SimulationResult
  close: () => void
  inspect: (role: AuthorRoleId) => void
  openCatalog: () => void
}) {
  const entry = plan.review.find((r) => r.authorFamily === family)
  const planned = entry?.reviewers[0]
  const step = run?.author?.family === family ? run.steps.find((x) => x.nodeId?.startsWith('reviewer:')) : undefined
  // The simulation details belong to the family, but the header belongs to the clicked basin.
  const next = matrix && returnTo?.endsWith(':next')
  const ineligible = matrix && !!planned && !entry.independent && plan.selection.requireIndependentReview
  const kind = next ? 'Next in line' : 'Reviewer'
  const firstLabel = matrix && !entry?.independent ? 'Same-family reviewer' : 'Preferred reviewer'
  const sameFamilyDetail = ineligible ? 'Independent review requires another model family.' : 'Only this family can review. Use a fresh context.'
  const needsPerson = matrix && (!planned || ineligible)
  const route = next ? entry?.reviewers[1] : traced && step ? step.route : planned
  const warnings = plan.diagnostics.warnings.filter((w) => w.code.startsWith('REVIEW') && w.message.includes(familyLabel(family) + ' work'))
  const writes = (role: AuthorRoleId) => plan.assignments.find((a) => a.role === role)?.primary.family === family
  return (
    <Panel
      basin={returnTo ?? reviewBasin(family)}
      modal={modal}
      title={`${familyLabel(family)} work`}
      kind={ineligible ? 'Ineligible: same family' : kind + (!entry ? ' · simulation only' : entry.status !== 'independent' ? ' · ' + entry.status : '')}
      route={route}
      effort={route && effortOn(plan, route, 'review')}
      close={close}
    >
      {step && (
        <section className="running" aria-label="Review in this simulation">
          <h3>In this simulation</h3>
          <dl>
            <div>
              <dt>Active review</dt>
              <dd>
                {step.route ? <Named route={step.route} /> : 'No reviewer in this simulation'}
                {step.askFirst && <b className="badge ask">Payment approval required</b>}
              </dd>
            </div>
            {entry && !ineligible && step.route?.id !== planned?.id && (
              <div>
                <dt>Planned review</dt>
                <dd>{planned ? <Named route={planned} /> : 'No reviewer'}</dd>
              </div>
            )}
          </dl>
          <p className={step.kind === 'blocked' ? 'alert' : undefined}>{step.detail}</p>
        </section>
      )}
      <section>
        <h3>Who checks this work?</h3>
        {entry ? (
          <>
            <p>{matrix && entry.status === 'same-family' ? sameFamilyDetail : REVIEW_STATUS[entry.status]}</p>
            {entry.weak && <p>This reviewer is much weaker than your best one.</p>}
            {entry.reviewers.map((r, i) => (
              <div key={r.id}>
                <strong>{ineligible ? 'Ineligible: same family' : i ? 'Next in line' : firstLabel}</strong>
                <Named route={r} />
                {matrix && i > 0 && !ineligible && asksFirst(r, plan.selection) && (
                  <b className="badge ask">Payment approval required to switch</b>
                )}
              </div>
            ))}
          </>
        ) : (
          <p>Your plan gives this family no work. This review exists only in the simulation.</p>
        )}
        {warnings.map((w, i) => (
          <p key={i} className="alert">
            {matrix && entry?.status === 'same-family' ? null : w.message}{' '}
            {needsPerson && w.code === 'REVIEW_NOT_INDEPENDENT'
              ? 'Have a person review this work until an eligible model from another family is available.'
              : w.remedy}
          </p>
        ))}
      </section>
      {route && (
        <section>
          <h3>{DISPATCH_LABEL[route.dispatch]} dispatch</h3>
          <p>{dispatchRule(plan.selection.harness, route.accessId).requirement}</p>
        </section>
      )}
      {entry && (
        <section>
          <h3>Roles reviewed for this family</h3>
          <div className="chips">
            {entry.roles.map((role) => (
              <button key={role} onClick={() => inspect(role)}>
                {ROLE_BY_ID[role].label}
                {!writes(role) && ' (backup)'}
              </button>
            ))}
          </div>
        </section>
      )}
      <Evidence route={route} plan={plan} openCatalog={openCatalog} />
    </Panel>
  )
}

export function Inspector({
  n,
  modal,
  plan,
  run,
  close,
  update,
  confirmOptOut,
  openCatalog,
}: {
  modal: boolean
  n: GraphNode
  plan: OrchestrationPlan
  run?: SimulationResult
  close: () => void
  update: ConfigProps['update']
  confirmOptOut: (id: string) => void
  openCatalog: () => void
}) {
  const s = plan.selection,
    a = plan.assignments.find((x) => x.role === n.role),
    route = n.kind === 'junction' ? a?.primary : n.route
  const excluded = a?.excluded ?? plan.uncovered.find((u) => u.role === n.role)?.excluded
  const reviewOf = (author?: Route) => plan.review.find((r) => r.roles.includes(n.role) && (!author || r.authorFamily === author.family))
  const planned = reviewOf(a?.primary)
  const runner = a?.alternatives.find((x) => x.closeCall) ?? a?.alternatives[0]
  const simulated = run?.classification.role === n.role ? run : undefined
  // The plan's reviewer belongs to the primary. A run may use another one.
  const replanned = !!simulated?.reviewNeeded && (simulated.usedFallback || simulated.reviewer?.id !== planned?.reviewers[0]?.id)
  const forBackup = n.kind === 'fallback' && !!route && !replanned
  const review = forBackup ? reviewOf(route) : planned
  const optOuts = pendingOptOuts(s).filter(
    (o) =>
      route?.accessId === o.id ||
      excluded?.some((x) => x.route.accessId === o.id && x.reasons.some((r) => r.kind === 'privacy' && r.policy === 'opt-out')),
  )
  function pin(id?: string) {
    const pinnedRoutes = { ...s.pinnedRoutes }
    if (id) pinnedRoutes[n.role] = id
    else delete pinnedRoutes[n.role]
    update({ pinnedRoutes }, id ? 'Pinned route' : 'Restored automatic routing')
  }
  return (
    <Panel
      basin={n.id}
      modal={modal}
      title={ROLE_BY_ID[n.role].label}
      kind={KIND[n.kind] + (n.state !== 'assigned' && n.state !== 'direct-work' ? ' · ' + n.state : '')}
      route={route}
      effort={n.effort ?? a?.effort}
      close={close}
    >
      {run && n.kind === 'orchestrator' && <Orchestrating run={run} planned={a?.primary} />}
      {simulated && <Running run={simulated} plan={plan} primary={a?.primary} />}
      <section>
        {route && (
          <>
            <h3>{DISPATCH_LABEL[route.dispatch]} dispatch</h3>
            <p>{dispatchRule(s.harness, route.accessId).requirement}</p>
          </>
        )}
        {plan.diagnostics.warnings
          .filter((w) => w.roles.includes(n.role))
          .map((w, i) => (
            <p key={i} className="alert">
              {w.message} {w.remedy}
            </p>
          ))}
        {optOuts.length > 0 && (
          <div className="remedy">
            <p>
              May train on your data. Turn training off in the provider's settings first, then confirm it here to
              clear this access for protected work.
            </p>
            {optOuts.map((o) => (
              <button key={o.id} className="soft" onClick={() => confirmOptOut(o.id)}>
                <ShieldCheck />
                Confirm opt-out · {o.label}
              </button>
            ))}
          </div>
        )}
        {s.pinnedRoutes[n.role] && (
          <button className="soft" onClick={() => pin()}>
            Restore automatic routing
          </button>
        )}
      </section>
      {a && (
        <section>
          <h3>Why this model?</h3>
          {a.primary.id !== route?.id && <strong>Primary · {routeLabel(a.primary)}</strong>}
          {a.reasons.map((r, i) => (
            <p key={i}>{explainReason(r, plan)}</p>
          ))}
          {a.closeCall && runner && (
            <details>
              <summary>≈ Close call</summary>
              {routeLabel(runner.route)} · {runner.tradeOffs.map(explainTradeOff).join(', ')}.{' '}
              {explainEffect(runner.effect)}
            </details>
          )}
        </section>
      )}
      <Evidence route={route} plan={plan} openCatalog={openCatalog} />
      <section>
        <h3>Fallbacks & reviewer</h3>
        {a?.fallbacks.length ? (
          a.fallbacks.map((f) => (
            <p key={f.route.id} className="route">
              <FamilyMark family={f.route.family} />
              <span>
                {routeLabel(f.route)}
                {f.askFirst ? ' · ask first' : ''}
                {f.degraded ? ' · reduced fit' : ''}
                {f.sameQuota ? ' · same quota, for an outage only' : ''}
              </span>
            </p>
          ))
        ) : (
          <p>No fallback available</p>
        )}
        {replanned && (
          <>
            <strong>Active review</strong>
            {simulated?.reviewer ? (
              <p className="route">
                <FamilyMark family={simulated.reviewer.family} />
                <span>{routeLabel(simulated.reviewer)}</span>
              </p>
            ) : (
              <p>No reviewer in this simulation</p>
            )}
          </>
        )}
        <strong>
          {replanned ? 'Planned review for the primary' : forBackup ? 'Review if this backup writes' : 'Review'} · {review?.status ?? 'none'}
        </strong>
        {review?.reviewers.map((r) => (
          <p key={r.id} className="route">
            <FamilyMark family={r.family} />
            <span>{routeLabel(r)}</span>
          </p>
        ))}
      </section>
      <section>
        <details>
          <summary>Excluded candidates ({excluded?.length ?? 0})</summary>
          {excluded?.map((x) => (
            <p key={x.route.id}>
              <strong>{routeLabel(x.route)}</strong> {x.reasons.map(explainExclusion).join(' ')}
            </p>
          ))}
        </details>
      </section>
      <section>
        <h3>Ranked alternatives</h3>
        {a?.alternatives.length ? (
          a.alternatives.map((x, i) => (
            <article key={x.route.id}>
              <strong>
                {i + 1}. {routeLabel(x.route)}
              </strong>
              <p>
                {x.tradeOffs.map(explainTradeOff).join(', ')}. {explainEffect(x.effect)}
              </p>
              <button className="soft" onClick={() => pin(x.route.id)}>
                <Pin />
                Pin route
              </button>
            </article>
          ))
        ) : (
          <p>No other eligible routes.</p>
        )}
      </section>
    </Panel>
  )
}

/** The main session of the traced task, which every run goes through. */
function Orchestrating({ run, planned }: { run: SimulationResult; planned?: Route }) {
  const classify = run.steps.find((s) => s.kind === 'classify')
  const blocked = run.steps.find((s) => s.kind === 'blocked' && s.nodeId === ORCHESTRATOR_NODE)
  const route = (r: Route) => (
    <span className="route">
      <FamilyMark family={r.family} />
      <strong>{routeLabel(r)}</strong>
    </span>
  )
  return (
    <section className="running" aria-label="Orchestration in this simulation">
      <h3>Orchestration in this simulation</h3>
      <dl>
        <div>
          <dt>Planned orchestrator</dt>
          <dd>{planned ? route(planned) : 'No route'}</dd>
        </div>
        <div>
          <dt>Running orchestrator</dt>
          <dd>
            {run.orchestrator ? route(run.orchestrator) : 'Nobody: the task is blocked'}
            {classify?.askFirst && <b className="badge ask">Payment approval required</b>}
          </dd>
        </div>
      </dl>
      {blocked && (
        <p className="alert">
          {blocked.title}. {blocked.detail}
        </p>
      )}
    </section>
  )
}

/** What the traced task really does, next to what the plan intended. */
function Running({ run, plan, primary }: { run: SimulationResult; plan: OrchestrationPlan; primary?: Route }) {
  const outage = primaryOutage(run, plan)
  const reroute = run.steps.find((s) => s.kind === 'reroute')
  const review = run.steps.find((s) => s.kind === 'review')
  const blocked = run.steps.find((s) => s.kind === 'blocked')
  const row = (label: string, route: Route | null | undefined, empty: string, extra?: React.ReactNode) => (
    <div>
      <dt>{label}</dt>
      <dd>
        {route ? (
          <span className="route">
            <FamilyMark family={route.family} />
            <strong>{routeLabel(route)}</strong>
          </span>
        ) : (
          empty
        )}
        {extra}
      </dd>
    </div>
  )
  const approval = <b className="badge ask">Payment approval required</b>
  return (
    <section className="running" aria-label="Current simulation">
      <h3>In this simulation</h3>
      <dl>
        {row('Planned primary', primary, 'No route', outage && <b className="badge out">{outage}</b>)}
        {row(
          'Active author',
          run.author,
          'Nobody: the task is blocked',
          <>
            {run.usedFallback && <b className="badge on">Fallback</b>}
            {reroute?.askFirst && approval}
            {reroute && <p>{reroute.detail}</p>}
          </>,
        )}
        {row('Reviewing model', run.reviewer, run.reviewNeeded ? 'No reviewer available' : 'Not needed: a passing test is enough', review?.askFirst && approval)}
      </dl>
      {blocked && (
        <p className="alert">
          {blocked.title}. {blocked.detail}
        </p>
      )}
    </section>
  )
}
