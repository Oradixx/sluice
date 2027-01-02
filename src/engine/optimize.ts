import { CATALOG_DATE } from '../catalog/index.ts'
import type { Assignment, OrchestrationPlan, UserSelection } from '../types.ts'
import { assignRoles, reasonsFor } from './assign.ts'
import { buildContext } from './context.ts'
import { diagnose } from './diagnostics.ts'
import { effortFor } from './effort.ts'
import { fallbacksFor } from './fallbacks.ts'
import { protectedLane } from './protected.ts'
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
  const candidates = reviewCandidates(ctx)
  const review = buildReviewMatrix(assignments, candidates, ctx)
  const lane = protectedLane({ assignments, review, reviewCandidates: candidates }, ctx)

  return {
    schemaVersion: 1,
    catalogDate: CATALOG_DATE,
    selection: ctx.selection,
    assignments,
    uncovered,
    review,
    reviewCandidates: candidates,
    protectedLane: lane,
    diagnostics: diagnose({ assignments, uncovered, review, protectedLane: lane, pins: result, today: options.today }, ctx),
  }
}
