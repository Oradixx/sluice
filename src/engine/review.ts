import { ROLE_BY_ID } from '../catalog/index.ts'
import type { Assignment, AuthorRoleId, Family, ReviewMatrixEntry, Route } from '../types.ts'
import { type EngineContext, compareIds } from './context.ts'
import { effortFor, targetEffort } from './effort.ts'
import { isEligible } from './eligibility.ts'
import { byUtility, routeFit } from './score.ts'

/** Depends on hard filters only, so a pin can add an author family but never remove a reviewer. */
export function reviewCandidates(ctx: EngineContext): Route[] {
  return ctx.routes.filter((r) => isEligible(r, 'review', ctx)).sort(byUtility('review', ctx))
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

  const fit = (r: Route) => routeFit(r, 'review', ctx)
  const floor = Math.max(...candidates.map(fit)) - ROLE_BY_ID.review.floorSlack

  return [...rolesByFamily]
    .sort(([a], [b]) => compareIds(a, b))
    .map(([authorFamily, roles]) => {
      const cross = candidates.filter((r) => r.family !== authorFamily)
      const independent = cross.length > 0
      const reviewers = pickReviewers(independent ? cross : candidates, (r) => fit(r) >= floor)
      const ownsOtherFamily = ctx.routes.some((r) => r.family !== authorFamily)
      return {
        authorFamily,
        roles: [...roles],
        reviewers,
        effort: reviewers[0] ? effortFor(reviewers[0], 'review', ctx) : targetEffort('review', ctx),
        independent,
        status: independent ? 'independent' : ownsOtherFamily ? 'blocked' : reviewers.length > 0 ? 'same-family' : 'none',
        weak: independent && fit(reviewers[0]!) < floor,
      }
    })
}

/** The best reviewer, plus a backup in another quota pool when there is one. */
function pickReviewers(ranked: Route[], strong: (r: Route) => boolean): Route[] {
  const [first, ...rest] = ranked
  if (!first) return []
  const otherPool = rest.filter((r) => r.pool !== first.pool)
  const backup = otherPool.find(strong) ?? otherPool[0] ?? rest[0]
  return backup ? [first, backup] : [first]
}
