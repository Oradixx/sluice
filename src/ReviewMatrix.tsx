import type { CSSProperties } from 'react'
import { ROLE_BY_ID } from './catalog'
import { accessLabel, familyLabel, modelLabel } from './engine'
import { FamilyMark } from './FamilyMark'
import { dyeOf } from './hydraulic/dyes'
import type { OrchestrationPlan, ReviewMatrixEntry } from './types'

const STATUS: Record<ReviewMatrixEntry['status'], [label: string, detail: string]> = {
  independent: ['Independent', 'Another family checks this work.'],
  'same-family': ['Same family', 'Only another model of this family can review. Use a fresh context.'],
  blocked: ['Blocked', 'Another family is in your stack, but your limits exclude it.'],
  none: ['No reviewer', 'Nothing in your stack can review this work.'],
}

/** Every author family, and the basins its work drains into. */
export function ReviewMatrix({ plan }: { plan: OrchestrationPlan }) {
  return (
    <section className="matrix" aria-label="Review Matrix">
      <h2>Who reviews whose work</h2>
      <p>Only critical work, or what you ask for, gets a review. Includes families that only write as a fallback. The first reviewer is preferred.</p>
      {plan.review.length === 0 && <p>No assigned families to review.</p>}
      {plan.review.map((r) => {
        const [label, statusDetail] = STATUS[r.status]
        const writers = new Set(
          plan.assignments
            .filter((a) => r.roles.includes(a.role))
            .flatMap((a) => [a.primary, ...a.fallbacks.map((f) => f.route)])
            .filter((t) => t.family === r.authorFamily)
            .map((t) => t.modelId),
        )
        const selfReview = !!r.reviewers[0] && writers.has(r.reviewers[0].modelId)
        const ineligible = r.status === 'blocked' && plan.selection.requireIndependentReview
        const detail =
          r.status === 'same-family' && selfReview ? 'The same model reviews its own work. Use a fresh context.' : statusDetail
        const dye = { '--dye': dyeOf(r.authorFamily) } as CSSProperties
        return (
          <article key={r.authorFamily} className={r.status} style={dye}>
            <div className="basin author">
              <FamilyMark family={r.authorFamily} />
              <h3>{familyLabel(r.authorFamily)} writes</h3>
              <small>{r.roles.map((id) => ROLE_BY_ID[id].label).join(', ')}</small>
            </div>
            <div className="channel">
              <strong>{label}</strong>
              <i className="water" aria-hidden="true" />
              <small>
                {detail}
                {r.weak && ' This reviewer is much weaker than your best one.'}
              </small>
            </div>
            <ol className="reviewers">
              {r.reviewers.map((t) => (
                <li key={t.id} className="basin" style={{ '--dye': dyeOf(t.family) } as CSSProperties}>
                  <FamilyMark family={t.family} />
                  <strong>{modelLabel(t)}</strong>
                  <small>
                    {accessLabel(t)} · {r.effort} effort
                  </small>
                  {ineligible && <b className="badge out">Ineligible: same family</b>}
                </li>
              ))}
              {r.reviewers.length === 0 && <li className="basin dry">Dry basin</li>}
            </ol>
          </article>
        )
      })}
    </section>
  )
}
