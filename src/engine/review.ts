import { ROLE_BY_ID } from '../catalog/index.ts'
import type { Assignment, AuthorRoleId, Family, OrchestrationPlan, ReviewMatrixEntry, Route, UserSelection } from '../types.ts'
import { type EngineContext, buildContext, compareIds } from './context.ts'
import { effortFor, targetEffort } from './effort.ts'
import { isEligible } from './eligibility.ts'
import { includedQuotaFirst } from './fallbacks.ts'
import { byUtility, routeFit } from './score.ts'

/** Depends on hard filters only, so a pin can add an author family but never remove a reviewer. */
export function reviewCandidates(ctx: EngineContext): Route[] {
  return ctx.routes.filter((r) => isEligible(r, 'review', ctx)).sort(byUtility('review', ctx))
}

function meetsReviewFloor(candidates: Route[], ctx: EngineContext) {
  const fit = (r: Route) => routeFit(r, 'review', ctx)
  const floor = Math.max(...candidates.map(fit)) - ROLE_BY_ID.review.floorSlack
  return (r: Route) => fit(r) >= floor
}

/**
 * Review is a matrix, not one slot: when a fallback changes the author's family,
 * the reviewer must change too.
 */
export function buildReviewMatrix(assignments: Assignment[], candidates: Route[], ctx: EngineContext): ReviewMatrixEntry[] {
  const rolesByFamily = new Map<Family, Set<AuthorRoleId>>()
  for (const { role, primary, fallbacks } of assignments) {
    for (const { family } of [primary, ...fallbacks.map((f) => f.route)]) {
      rolesByFamily.set(family, (rolesByFamily.get(family) ?? new Set()).add(role))
    }
  }

  const strong = meetsReviewFloor(candidates, ctx)
  return [...rolesByFamily]
    .sort(([a], [b]) => compareIds(a, b))
    .map(([authorFamily, roles]) => {
      const cross = candidates.filter((r) => r.family !== authorFamily)
      const independent = cross.length > 0
      const reviewers = pickReviewers(independent ? cross : candidates, ctx.selection, strong)
      const ownsOtherFamily = ctx.routes.some((r) => r.family !== authorFamily)
      return {
        authorFamily,
        roles: [...roles],
        reviewers,
        effort: reviewers[0] ? effortFor(reviewers[0], 'review', ctx) : targetEffort('review', ctx),
        independent,
        status: independent ? 'independent' : ownsOtherFamily ? 'blocked' : reviewers.length > 0 ? 'same-family' : 'none',
        weak: independent && !strong(reviewers[0]!),
      }
    })
}

/** Reviewers for sensitive work by a family: best first, at most two, all cleared for it. */
export function clearedReviewers(
  authorFamily: Family,
  isCleared: (r: Route) => boolean,
  candidates: Route[],
  ctx: EngineContext,
): Route[] {
  const ranked = candidates.filter(isCleared)
  const cross = ranked.filter((r) => r.family !== authorFamily)
  if (!cross.length && ctx.selection.requireIndependentReview) return []
  return pickReviewers(cross.length ? cross : ranked, ctx.selection, meetsReviewFloor(candidates, ctx))
}

/** The same rule for a finished plan. The export and the simulator both use it, so they agree. */
export function protectedReviewers(plan: OrchestrationPlan, authorFamily: Family): Route[] {
  const lane = new Set(plan.protectedLane.map((r) => r.id))
  return clearedReviewers(authorFamily, (r) => lane.has(r.id), plan.reviewCandidates, buildContext(plan.selection))
}

/** The best reviewer, plus a backup from another pool when available. */
function pickReviewers(ranked: Route[], selection: UserSelection, strong: (r: Route) => boolean): Route[] {
  const [first, ...rest] = [...ranked.filter(strong), ...ranked.filter((r) => !strong(r))]
  if (!first) return []
  const otherPool = rest.filter((r) => r.pool !== first.pool)
  const backup = includedQuotaFirst(otherPool, first, selection, strong).find(strong) ?? otherPool[0] ?? rest.find(strong) ?? rest[0]
  return backup ? [first, backup] : [first]
}
