import { ACCESS_BY_ID, ROLE_BY_ID, customKey } from '../catalog/index.ts'
import type { AccessKind, Assignment, AuthorRoleId, Fallback, Route, UserSelection } from '../types.ts'
import { type RoleCandidates, overloadOf, poolCapacity } from './assign.ts'
import { type EngineContext, accessOf, entryOf, gatewayOf } from './context.ts'
import { effortFor } from './effort.ts'
import { byUtility, routeFit, utilityOf } from './score.ts'

const MAX_FALLBACKS = 2

/** Another quota at the same reseller: no help when the reseller itself is down. */
const sharesGateway = (a: Route, b: Route): boolean => gatewayOf(a) !== undefined && gatewayOf(a) === gatewayOf(b)

/**
 * Backups for an empty quota: each one uses another pool, because one on the same exhausted
 * subscription is useless. Routes above the quality floor come first; weaker ones are flagged.
 * Included routes that are good enough for a balanced budget can still be weaker than the plan's
 * best: they never take every slot from an equivalent route, even a pay-per-use one.
 * When none of them is above the floor, a model of the primary's own quota that is comes first,
 * flagged `sameQuota`: it covers an outage. Without another pool, even a weak one does.
 * A backup through the primary's own gateway comes last among equals: one outage stops both.
 */
export function fallbacksFor({ role, eligible, qualified, floor }: RoleCandidates, primary: Route, ctx: EngineContext): Fallback[] {
  const order = byTakeover(role, ctx)
  const above = new Set(qualified)
  const belowFloor = eligible.filter((r) => !above.has(r)).sort(order)
  const fallback = (route: Route): Fallback => ({
    route,
    effort: effortFor(route, role, ctx),
    askFirst: mustAskFirst(accessOf(route, ctx).kind, ctx.selection),
    degraded: routeFit(route, role, ctx) < floor,
    sameQuota: route.pool === primary.pool,
  })
  const apart = (routes: Route[]) => [...routes.filter((r) => !sharesGateway(r, primary)), ...routes.filter((r) => sharesGateway(r, primary))]
  const ranked = [...apart(includedQuotaFirst([...qualified].sort(order), primary, ctx.selection)), ...apart(belowFloor)]
  const usedPools = new Set([primary.pool])
  const result: Fallback[] = []
  for (const route of ranked) {
    if (result.length === MAX_FALLBACKS) break
    if (usedPools.has(route.pool)) continue
    usedPools.add(route.pool)
    result.push(fallback(route))
  }
  if (result.some((f) => !f.degraded)) return result
  const equivalent = ranked.map(fallback).find((f) => !f.degraded && !f.sameQuota)
  if (equivalent) {
    const samePool = result.findIndex((f) => f.route.pool === equivalent.route.pool)
    // Another pool was left out, so every slot is taken.
    result[samePool < 0 ? MAX_FALLBACKS - 1 : samePool] = equivalent
    return result
  }
  const siblings = ranked.filter((r) => r.pool === primary.pool && r.id !== primary.id).map(fallback)
  const sibling = siblings.find((f) => !f.degraded) ?? (result.length === 0 ? siblings[0] : undefined)
  return sibling ? [sibling, ...result] : result
}

/**
 * Best first, like the primaries. A backup inherits all the work of the role, so a quota too
 * small for it loses the same points as in the plan search.
 */
function byTakeover(role: AuthorRoleId, ctx: EngineContext): (a: Route, b: Route) => number {
  const values = new Map(ctx.routes.map((r) => [
    r.id,
    utilityOf(r, role, ctx) -
      overloadOf(ROLE_BY_ID[role].volume * entryOf(r, ctx).drain, poolCapacity(r.pool, ctx)) / ctx.goal.roleImportance[role],
  ]))
  const value = (r: Route) => values.get(r.id)!
  const byUse = byUtility(role, ctx)
  return (a, b) => value(b) - value(a) || byUse(a, b)
}

/**
 * Order for the routes that back up `first`. A plan with two quotas is already paid for:
 * once a route uses that plan, its other quota comes before any pay-per-use route, and so
 * does every included route that ranks above it. Otherwise the ranking does not change.
 * Only `qualified` routes move, so a weak route never overtakes a strong one.
 */
export function includedQuotaFirst(
  ranked: Route[],
  first: Route,
  selection: UserSelection,
  qualified: (r: Route) => boolean = () => true,
): Route[] {
  const left = [...ranked]
  const used = [first]
  const included = (r: Route) => qualified(r) && accessKind(r, selection) !== 'api'
  const isOtherQuota = (r: Route) => included(r) && used.some((u) => u.accessId === r.accessId) && used.every((u) => u.pool !== r.pool)
  const twoQuotas = ranked.filter((r) => ACCESS_BY_ID.get(r.accessId)?.separateQuotas)
  while (left.length > 0) {
    const jump = accessKind(left[0]!, selection) === 'api' && twoQuotas.some((r) => left.includes(r) && isOtherQuota(r))
    used.push(...left.splice(jump ? left.findIndex(included) : 0, 1))
  }
  return used.slice(1)
}

/**
 * The route that replaces a primary that cannot run. The exported rules only allow the listed
 * fallbacks. Sensitive work is the exception: any usable route that passes the hard filters of
 * the role may step in, and the caller only calls a cleared route usable.
 */
export function standInFor(a: Assignment, selection: UserSelection, usable: (r: Route) => boolean, sensitive: boolean): Route | undefined {
  const qualified = new Set(a.alternatives.map((x) => x.route.id))
  const qualifies = (r: Route) => qualified.has(r.id)
  const listed = a.fallbacks.map((f) => f.route)
  const belowFloor = a.excluded.filter((x) => x.reasons.every((r) => r.kind === 'quality-floor')).map((x) => x.route)
  // `degraded` compares with paid routes too, so it would push an included fallback behind them.
  const ranked = sensitive
    ? unique([...listed.filter(qualifies), ...a.alternatives.map((x) => x.route), ...listed, ...belowFloor])
    : listed
  return includedQuotaFirst(ranked.filter(usable), a.primary, selection, qualifies)[0]
}

/** The first route of each ID. */
const unique = (routes: Route[]): Route[] => [...new Map(routes.map((r) => [r.id, r])).values()]

function accessKind(route: Route, selection: UserSelection): AccessKind {
  const custom = selection.customModels.find((c) => customKey(c.id) === route.accessId)
  return ACCESS_BY_ID.get(route.accessId)?.kind ?? custom?.kind ?? 'api'
}

export function mustAskFirst(kind: AccessKind, { budget, allowPaidFallback }: UserSelection): boolean {
  return kind === 'api' && (budget !== 'performance' || !allowPaidFallback)
}

/** The same rule for a finished plan: does a switch to this route need the user's approval? */
export function asksFirst(route: Route, selection: UserSelection): boolean {
  return mustAskFirst(accessKind(route, selection), selection)
}
