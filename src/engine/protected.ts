import type { Assignment, ReviewMatrixEntry, Route } from '../types.ts'
import { type EngineContext, accessOf } from './context.ts'
import { standInFor } from './fallbacks.ts'
import { clearedReviewers } from './review.ts'

/** Local, contractually excluded from training, or an opt-out the user confirmed. "unknown" fails. */
function neverTrains(route: Route, ctx: EngineContext): boolean {
  const access = accessOf(route, ctx)
  return (
    access.kind === 'local' ||
    access.trainsOnData === 'no' ||
    (access.trainsOnData === 'opt-out' && ctx.selection.trainingOptOutIds.includes(access.id))
  )
}

/** Every route whose data policy and price would allow sensitive work. */
export function clearedRoutes(ctx: EngineContext): Route[] {
  const paid = (route: Route) => ctx.selection.budget === 'free-only' && accessOf(route, ctx).kind === 'api'
  return ctx.routes.filter((route) => !paid(route) && neverTrains(route, ctx))
}

const PER_ACCESS = 6

interface PlanParts {
  assignments: Assignment[]
  review: ReviewMatrixEntry[]
  reviewCandidates: Route[]
}

/**
 * The only routes allowed to see sensitive data. The preview and every exported file read this
 * one list, so none of them allows a route that another one forbids.
 *
 * A gateway can clear thirty models, and every session loads the list. So each access keeps what
 * the plan already uses, the route that takes over each role when its own cannot run, its
 * reviewers, then its best models up to a limit.
 */
export function protectedLane({ assignments, review, reviewCandidates }: PlanParts, ctx: EngineContext): Route[] {
  const cleared = clearedRoutes(ctx)
  const ids = new Set(cleared.map((r) => r.id))
  const isCleared = (r: Route) => ids.has(r.id)
  const needed = new Set([
    ...assignments.flatMap((a) => [a.primary, ...a.fallbacks.map((f) => f.route)]),
    ...assignments.flatMap((a) => standInFor(a, ctx.selection, (r) => isCleared(r) && r.id !== a.primary.id, true) ?? []),
    ...review.flatMap((r) => r.reviewers),
    ...[...new Set(cleared.map((r) => r.family))].flatMap((family) => clearedReviewers(family, isCleared, reviewCandidates, ctx)),
  ].map((r) => r.id))
  const rank = new Map(reviewCandidates.map((r, i) => [r.id, i]))
  const order = (r: Route) => (needed.has(r.id) ? -1 : (rank.get(r.id) ?? rank.size))

  const kept = new Set<string>()
  for (const accessId of new Set(cleared.map((r) => r.accessId))) {
    const routes = cleared.filter((r) => r.accessId === accessId).sort((a, b) => order(a) - order(b))
    for (const r of routes.slice(0, Math.max(PER_ACCESS, routes.filter((x) => needed.has(x.id)).length))) kept.add(r.id)
  }
  return cleared.filter((r) => kept.has(r.id))
}
