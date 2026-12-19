import { X, Pin } from 'lucide-react'
import { ROLE_BY_ID, MODEL_BY_ID, dispatchRule, customModel } from './catalog'
import {
  routeLabel,
  explainEffect,
  explainExclusion,
  explainReason,
  explainTradeOff,
  DISPATCH_LABEL,
  modelLabel,
  accessLabel,
} from './engine'
import type { ConfigProps } from './Configure'
import type { GraphNode, OrchestrationPlan } from './types'
export function Inspector({
  n,
  modal,
  plan,
  close,
  update,
}: {
  modal: boolean
  n: GraphNode
  plan: OrchestrationPlan
  close: () => void
  update: ConfigProps['update']
}) {
  const s = plan.selection,
    a = plan.assignments.find((x) => x.role === n.role),
    route = n.kind === 'junction' ? a?.primary : n.route
  const model =
    route &&
    (MODEL_BY_ID.get(route.modelId) ?? s.customModels.map(customModel).find((m) => m.id === route.modelId))
  const excluded = a?.excluded ?? plan.uncovered.find((u) => u.role === n.role)?.excluded
  const review = plan.review.find((r) => r.roles.includes(n.role))
  const runner = a?.alternatives.find((x) => x.closeCall) ?? a?.alternatives[0]
  function pin(id?: string) {
    const pinnedRoutes = { ...s.pinnedRoutes }
    if (id) pinnedRoutes[n.role] = id
    else delete pinnedRoutes[n.role]
    update({ pinnedRoutes }, id ? 'Pinned route' : 'Restored automatic routing')
  }
  return (
    <aside
      className="inspector"
      role={modal ? 'dialog' : undefined}
      aria-modal={modal || undefined}
      aria-label="Route inspector"
    >
      <div className="row">
        <h2>{ROLE_BY_ID[n.role].label}</h2>
        <button aria-label="Close inspector" onClick={close}>
          <X />
        </button>
      </div>
      <section>
        <i>
          {n.kind} / {n.state}
        </i>
        {route && (
          <>
            <h2>{modelLabel(route)}</h2>
            <code>{route.nativeId}</code>
            <p>
              {accessLabel(route)} · {n.effort ?? a?.effort} effort
            </p>
            <strong>{DISPATCH_LABEL[route.dispatch]}</strong>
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
      {model && (
        <section>
          <h3>Catalog evidence</h3>
          {(['facts', 'ratings'] as const).map((k) => {
            const e = model.evidence[k]
            return (
              <p key={k}>
                {k === 'facts' ? 'Facts' : 'Editorial ratings'}{' '}
                <span className="meter" aria-label={e.confidence + ' confidence'}>
                  {[0, 1, 2].map((j) => (
                    <b key={j} className={j < { low: 1, medium: 2, high: 3 }[e.confidence] ? 'filled' : ''} />
                  ))}
                </span>{' '}
                {e.confidence} · {e.asOf}
              </p>
            )
          })}
        </section>
      )}
      <section>
        <h3>Fallbacks & reviewer</h3>
        {a?.fallbacks.length ? (
          a.fallbacks.map((f) => (
            <p key={f.route.id}>
              {routeLabel(f.route)}
              {f.askFirst ? ' · ask first' : ''}
              {f.degraded ? ' · reduced fit' : ''}
            </p>
          ))
        ) : (
          <p>No fallback available</p>
        )}
        <strong>Review · {review?.status ?? 'none'}</strong>
        {review?.reviewers.map((r) => (
          <p key={r.id}>{routeLabel(r)}</p>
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
    </aside>
  )
}
