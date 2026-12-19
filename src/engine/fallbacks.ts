import { ACCESS_BY_ID, customKey } from '../catalog/index.ts'
import type { AccessKind, Fallback, Route, UserSelection } from '../types.ts'
import type { RoleCandidates } from './assign.ts'
import { type EngineContext, accessOf, isPaidPerUse } from './context.ts'
import { effortFor } from './effort.ts'
import { byUtility } from './score.ts'

const MAX_FALLBACKS = 2

/**
 * Each fallback uses another quota pool: one on the same exhausted subscription
 * is useless. Routes above the quality floor come first; weaker ones are flagged.
 */
export function fallbacksFor({ role, eligible, qualified }: RoleCandidates, primary: Route, ctx: EngineContext): Fallback[] {
  const belowFloor = eligible.filter((r) => !qualified.includes(r)).sort(byUtility(role, ctx))
  const usedPools = new Set([primary.pool])
  const result: Fallback[] = []
  for (const route of [...includedQuotaFirst(qualified, primary, ctx), ...belowFloor]) {
    if (result.length === MAX_FALLBACKS) break
    if (usedPools.has(route.pool)) continue
    usedPools.add(route.pool)
    result.push({
      route,
      effort: effortFor(route, role, ctx),
      askFirst: mustAskFirst(accessOf(route, ctx).kind, ctx.selection),
      degraded: !qualified.includes(route),
    })
  }
  return result
}

/**
 * A plan with two quotas is already paid for, so its other quota comes before any
 * pay-per-use route. Better routes that cost nothing extra keep their place.
 */
function includedQuotaFirst(qualified: Route[], primary: Route, ctx: EngineContext): Route[] {
  const sibling = qualified.find((r) => r.accessId === primary.accessId && r.pool !== primary.pool)
  const firstPaid = qualified.findIndex((r) => isPaidPerUse(r, ctx))
  if (!sibling || firstPaid === -1 || qualified.indexOf(sibling) < firstPaid) return qualified
  return [...qualified.slice(0, firstPaid), sibling, ...qualified.slice(firstPaid).filter((r) => r !== sibling)]
}

export function mustAskFirst(kind: AccessKind, { budget, allowPaidFallback }: UserSelection): boolean {
  return kind === 'api' && (budget !== 'performance' || !allowPaidFallback)
}

/** The same rule for a finished plan: does a switch to this route need the user's approval? */
export function asksFirst(route: Route, selection: UserSelection): boolean {
  const custom = selection.customModels.find((c) => customKey(c.id) === route.accessId)
  return mustAskFirst(ACCESS_BY_ID.get(route.accessId)?.kind ?? custom?.kind ?? 'api', selection)
}
