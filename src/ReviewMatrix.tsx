import { useRef } from 'react'
import { ROLE_BY_ID } from './catalog'
import { accessLabel, effortLabel, effortOn, familyLabel, modelLabel, routeLabel } from './engine'
import { FamilyMark } from './FamilyMark'
import { reviewBasin } from './hydraulic/geometry'
import { useReviewScene } from './hydraulic/useReviewScene'
import { HydraulicCanvas } from './hydraulic/HydraulicCanvas'
import type { Light } from './hydraulic/lighting'
import type { AuthorRoleId, OrchestrationPlan, ReviewMatrixEntry } from './types'

const roles = (ids: AuthorRoleId[]) => ids.map((id) => ROLE_BY_ID[id].label).join(', ')

type Props = {
  plan: OrchestrationPlan
  light: Light
  hidden: boolean
  inspect: (id: string) => void
  selected?: string | undefined
}

/** One fork per author family, even when it only writes as a fallback. */
export function ReviewMatrix({ plan, light, hidden, inspect, selected }: Props) {
  const table = useRef<HTMLDivElement>(null)
  const scene = useReviewScene(table, plan, hidden)
  const independent = plan.review.filter((entry) => entry.independent).length
  function row(entry: ReviewMatrixEntry) {
    const { authorFamily, reviewers, status } = entry
    const name = familyLabel(authorFamily)
    const id = reviewBasin(authorFamily)
    const primary = entry.roles.filter((role) => plan.assignments.some((a) => a.role === role && a.primary.family === authorFamily))
    const backup = entry.roles.filter((role) => !primary.includes(role))
    const ineligible = !entry.independent && plan.selection.requireIndependentReview
    const self = status === 'same-family' && !!reviewers[0] && plan.assignments.some((a) =>
      [a.primary, ...a.fallbacks.map((f) => f.route)].some((route) => route.modelId === reviewers[0].modelId && route.family === authorFamily),
    )
    function target(part: string) {
      const key = id + ':' + part
      return { id: key, 'aria-pressed': selected === key, onClick: () => inspect(key) }
    }
    return (
      <article key={id} aria-label={name + ' work'} className={status}>
        <button className="node writer" {...target('author')}>
          <i className="ring" data-family={authorFamily} />
          <span>
            <strong>
              <span aria-hidden="true"><FamilyMark family={authorFamily} /></span> {name} writes
            </strong>
            {primary.length > 0 && <span>{roles(primary)}</span>}
            {backup.length > 0 && <span><b>Backup only</b> · {roles(backup)}</span>}
          </span>
        </button>
        <div className="reviewers">
          {status === 'blocked' && (
            <p className="alert"><b>Independent review blocked.</b> Your limits exclude the other families in your stack.</p>
          )}
          {status === 'same-family' && ineligible && (
            <p className="alert"><b>Independent review required.</b> Add another model family to review this work.</p>
          )}
          {status === 'same-family' && !ineligible && (
            <p className="alert">
              <b>Same family.</b> {self ? 'The same model reviews its own work.' : 'Only another model in this family can review.'} Use a fresh context.
            </p>
          )}
          {reviewers.map((route, i) => (
            <button
              key={route.id}
              className={'node ' + (i ? 'alternate' : 'preferred')}
              {...target(i ? 'next' : 'preferred')}
              title={routeLabel(route)}
              aria-description={`For ${name} work${entry.independent ? ' · Independent review' : ''}`}
            >
              <i className="ring" data-family={ineligible ? undefined : route.family} />
              <span>
                {!ineligible && <span className="role">{i ? 'Next in line' : entry.independent ? 'Preferred reviewer' : 'Same-family reviewer'}</span>}
                <strong>{modelLabel(route)}</strong>
                <FamilyMark family={route.family} /> {accessLabel(route)} · {effortLabel(route, effortOn(plan, route, 'review'))} effort
                {ineligible && <span className="alert">Ineligible: same family</span>}
                {!i && entry.weak && <span className="alert">This reviewer is much weaker than your best one.</span>}
              </span>
            </button>
          ))}
          {!reviewers.length && (
            <button className="node" {...target('dry')}>
              <i className="ring" />
              <span><strong>No reviewer</strong>Nothing in your stack can review this work.</span>
            </button>
          )}
        </div>
      </article>
    )
  }
  return (
    <section className="matrix" aria-label="Review Matrix">
      <div className="review-intro">
        <h2>Who reviews whose work</h2>
        <p>Reviews run only for critical work or on request.</p>
        {independent > 0 && <p>{independent === plan.review.length ? 'All reviews are independent.' : 'Independent reviewers come from a different family.'}</p>}
      </div>
      {plan.review.length ? (
        <div className="review-table" ref={table}>
          {scene && <HydraulicCanvas scene={scene} light={light} paused={hidden} />}
          {plan.review.map(row)}
        </div>
      ) : <p>No assigned families to review.</p>}
    </section>
  )
}
