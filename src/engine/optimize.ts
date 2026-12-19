import { CATALOG_DATE } from '../catalog/index.ts'
import type { Assignment, OrchestrationPlan, UserSelection } from '../types.ts'
import { assignRoles, reasonsFor } from './assign.ts'
import { buildContext } from './context.ts'
import { diagnose } from './diagnostics.ts'
import { effortFor } from './effort.ts'
import { protectedLane } from './eligibility.ts'
import { fallbacksFor } from './fallbacks.ts'
import { buildReviewMatrix, reviewCandidates } from './review.ts'

export interface OptimizeOptions {
  /** ISO date, used only to flag a stale catalog. */
  today?: string
}

/** Pure and deterministic: the same selection always gives the same plan. */
export function optimize(selection: UserSelection, options: OptimizeOptions = {}): OrchestrationPlan {
  const ctx = buildContext(selection)
  const result = assignRoles(ctx)

  const assignments = result.decisions.map((decision): Assignment => {
    const { candidates, primary, source, autoRouteId, alternatives, closeCall } = decision
    return {
      role: candidates.role,
      primary,
      effort: effortFor(primary, candidates.role, ctx),
      source,
      autoRouteId,
      reasons: reasonsFor(decision, ctx),
      closeCall,
      alternatives,
      excluded: candidates.excluded.filter((x) => x.route.id !== primary.id),
      fallbacks: fallbacksFor(candidates, primary, ctx),
    }
  })
  const uncovered = result.uncovered.map(({ role, excluded }) => ({ role, excluded }))
  const reviewers = reviewCandidates(ctx)
  const review = buildReviewMatrix(assignments, reviewers, ctx)
  const lane = protectedLane(ctx)

  return {
    schemaVersion: 1,
    catalogDate: CATALOG_DATE,
    selection: ctx.selection,
    assignments,
    uncovered,
    review,
    reviewCandidates: reviewers,
    protectedLane: lane,
    diagnostics: diagnose({ assignments, uncovered, review, protectedLane: lane, pins: result, today: options.today }, ctx),
  }
}
