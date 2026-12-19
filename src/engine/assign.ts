import { ROLE_BY_ID } from '../catalog/index.ts'
import type { Alternative, AuthorRoleId, ExcludedRoute, Reason, Route, TradeOff } from '../types.ts'
import { type EngineContext, accessOf, contextTokensOf, entryOf, isPaidPerUse, modelOf } from './context.ts'
import { hardExclusions } from './eligibility.ts'
import { byUtility, costOf, hasKnownCost, leadingDimension, modelTaskCost, modelValue, routeFit, utilityOf, wasteOf } from './score.ts'

/** Best-utility routes that always enter the search, whatever their pool. */
const TOP_CANDIDATES = 4
/** Upper bound per role once every other quota pool is represented. */
const MAX_CANDIDATES = 8
/** Plan-wide margin, out of 10,000, under which two choices are a close call. */
export const CLOSE_CALL_POINTS = 250
/** Drain and capacity are stored ×10, so dividing by 25 equals 4 × overload². */
const OVERLOAD_DIVISOR = 25

export interface RoleCandidates {
  role: AuthorRoleId
  /** Passed the hard filters. */
  eligible: Route[]
  /** Passed the quality floor too, best utility first. */
  qualified: Route[]
  /** The `qualified` routes that enter the search, in the same order. */
  searched: Route[]
  excluded: ExcludedRoute[]
}

export function candidatesFor(role: AuthorRoleId, ctx: EngineContext): RoleCandidates {
  const eligible: Route[] = []
  const excluded: ExcludedRoute[] = []
  for (const route of ctx.routes) {
    const [first, ...rest] = hardExclusions(route, role, ctx)
    if (first) excluded.push({ route, reasons: [first, ...rest] })
    else eligible.push(route)
  }

  const bestFit = Math.max(...eligible.map((r) => routeFit(r, role, ctx)))
  const floor = bestFit - ROLE_BY_ID[role].floorSlack
  const qualified: Route[] = []
  for (const route of eligible) {
    if (routeFit(route, role, ctx) >= floor) qualified.push(route)
    else excluded.push({ route, reasons: [{ kind: 'quality-floor' }] })
  }
  qualified.sort(byUtility(role, ctx))

  const searched = searchCandidates(qualified, ctx)
  return { role, eligible, qualified, searched, excluded }
}

/**
 * The top routes by utility, plus the best route of each other quota pool. A route
 * that looks mediocre for one role can still win the plan, because it leaves a
 * scarce quota to another role. Pools without a limit never compete for quota, so
 * only the best of them matters.
 */
function searchCandidates(qualified: Route[], ctx: EngineContext): Route[] {
  const kept = new Set(qualified.slice(0, TOP_CANDIDATES))
  const quotaOf = (r: Route) => (poolCapacity(r.pool, ctx) === Infinity ? 'unlimited' : r.pool)
  const pools = new Set([...kept].map(quotaOf))
  for (const route of qualified) {
    if (kept.size === MAX_CANDIDATES) break
    if (pools.has(quotaOf(route))) continue
    pools.add(quotaOf(route))
    kept.add(route)
  }
  return qualified.filter((r) => kept.has(r))
}

interface SearchSlot {
  role: AuthorRoleId
  routes: Route[]
  /** The last route is measured but can never be picked (a pin outside the search). */
  measureOnlyLast?: boolean
}

interface SearchResult {
  picks: Map<AuthorRoleId, Route>
  /** Best plan value when a role is forced to a route. */
  forced: Map<AuthorRoleId, Map<string, number>>
}

/**
 * Exact branch and bound. It maximizes importance-weighted utility minus a
 * quadratic penalty on overloaded quota pools. A greedy pass would give the best
 * quota to whichever role came first.
 */
export function searchPlans(slots: SearchSlot[], ctx: EngineContext): SearchResult {
  const active = slots.filter((s) => s.routes.length > 0)
  const pools = [...new Set(active.flatMap((s) => s.routes.map((r) => r.pool)))]
  const capacity = pools.map((pool) => poolCapacity(pool, ctx))
  const load = pools.map(() => 0)

  const value = active.map((s) => s.routes.map((r) => ctx.goal.roleImportance[s.role] * utilityOf(r, s.role, ctx)))
  const drain = active.map((s) => s.routes.map((r) => ROLE_BY_ID[s.role].volume * entryOf(r, ctx).drain))
  const poolIndex = active.map((s) => s.routes.map((r) => pools.indexOf(r.pool)))
  const forced = active.map((s) => s.routes.map(() => -Infinity))
  const current = active.map(() => 0)
  const overload = (p: number, units: number): number => {
    const over = units - capacity[p]!
    return over > 0 ? Math.floor((over * over) / OVERLOAD_DIVISOR) : 0
  }
  /**
   * Value minus the overload that the route causes alone. The penalty is convex, so a
   * shared pool never costs less than the sum of these: the bounds below stay exact.
   */
  const ceiling = value.map((v, i) => v.map((x, j) => x - overload(poolIndex[i]![j]!, drain[i]![j]!)))
  const maxValue = ceiling.map((v) => Math.max(...v))
  /** Best value that the roles from a depth onward could still add. */
  const remaining = [...maxValue, 0]
  for (let i = active.length - 1; i >= 0; i--) remaining[i] = maxValue[i]! + remaining[i + 1]!
  const penalty = (p: number): number => overload(p, load[p]!)

  let best = -Infinity
  let bestPick: number[] = []

  /** Penalties only grow with load, so `bound` is never below a plan in this subtree. */
  const canImprove = (depth: number, bound: number, pickable: boolean): boolean => {
    if (pickable && bound > best) return true
    for (let i = 0; i < depth; i++) if (bound > forced[i]![current[i]!]!) return true
    for (let i = depth; i < active.length; i++) {
      const slack = bound - maxValue[i]!
      for (let j = 0; j < ceiling[i]!.length; j++) if (slack + ceiling[i]![j]! > forced[i]![j]!) return true
    }
    return false
  }

  /** `score` already includes the overload penalties. */
  const visit = (depth: number, score: number, pickable: boolean): void => {
    if (depth === active.length) {
      for (let i = 0; i < current.length; i++) {
        if (score > forced[i]![current[i]!]!) forced[i]![current[i]!] = score
      }
      // Strictly greater: candidates are pre-sorted, so the first optimum honors the tie-break.
      if (pickable && score > best) {
        best = score
        bestPick = [...current]
      }
      return
    }
    if (!canImprove(depth, score + remaining[depth]!, pickable)) return
    const slot = active[depth]!
    for (let j = 0; j < slot.routes.length; j++) {
      const p = poolIndex[depth]![j]!
      const d = drain[depth]![j]!
      const before = penalty(p)
      current[depth] = j
      load[p]! += d
      visit(depth + 1, score + value[depth]![j]! + before - penalty(p), pickable && !(slot.measureOnlyLast && j === slot.routes.length - 1))
      load[p]! -= d
    }
  }
  visit(0, 0, true)

  return {
    picks: new Map(active.map((s, i) => [s.role, s.routes[bestPick[i]!]!])),
    forced: new Map(active.map((s, i) => [s.role, new Map(s.routes.map((r, j) => [r.id, forced[i]![j]!]))])),
  }
}

export function poolCapacity(pool: string, ctx: EngineContext): number {
  for (const access of ctx.accesses.values()) {
    if (access.pool === pool || access.separateQuotas?.some((q) => q.pool === pool)) return access.capacity ?? Infinity
  }
  return Infinity
}

export interface RoleDecision {
  candidates: RoleCandidates
  primary: Route
  source: 'auto' | 'pin'
  autoRouteId: string
  alternatives: Alternative[]
  closeCall: boolean
}

export interface AssignResult {
  decisions: RoleDecision[]
  uncovered: RoleCandidates[]
  /** Pins that fail a hard filter or are no longer owned. They stay saved. */
  ineligiblePins: { role: AuthorRoleId; routeId: string }[]
  pinsBelowFloor: { role: AuthorRoleId; route: Route }[]
}

export function assignRoles(ctx: EngineContext): AssignResult {
  const all = ctx.roles.map((role) => candidatesFor(role, ctx))
  const pins = new Map<AuthorRoleId, Route>()
  const ineligiblePins: AssignResult['ineligiblePins'] = []
  const pinsBelowFloor: AssignResult['pinsBelowFloor'] = []

  for (const { role, eligible, qualified } of all) {
    const routeId = ctx.selection.pinnedRoutes[role]
    if (!routeId) continue
    const route = eligible.find((r) => r.id === routeId)
    if (!route) {
      ineligiblePins.push({ role, routeId })
      continue
    }
    pins.set(role, route)
    if (!qualified.includes(route)) pinsBelowFloor.push({ role, route })
  }

  const slotFor = (c: RoleCandidates): SearchSlot => {
    const pin = pins.get(c.role)
    return { role: c.role, routes: pin ? [pin] : c.searched }
  }
  const main = searchPlans(all.map(slotFor), ctx)

  const decisions: RoleDecision[] = []
  const uncovered: RoleCandidates[] = []
  for (const candidates of all) {
    const { role, searched } = candidates
    const primary = main.picks.get(role)
    if (!primary) {
      uncovered.push(candidates)
      continue
    }
    const pinned = pins.has(role)
    // A pinned role needs a second pass with only that role released.
    const free = pinned ? searchPlans(all.map((c) => (c.role === role ? releasedSlot(role, searched, primary) : slotFor(c))), ctx) : main
    const alternatives = rankAlternatives(candidates, primary, free.forced.get(role)!, ctx)
    decisions.push({
      candidates,
      primary,
      source: pinned ? 'pin' : 'auto',
      autoRouteId: free.picks.get(role)!.id,
      alternatives,
      closeCall: !pinned && alternatives.some((a) => a.closeCall),
    })
  }
  return { decisions, uncovered, ineligiblePins, pinsBelowFloor }
}

function releasedSlot(role: AuthorRoleId, searched: Route[], pin: Route): SearchSlot {
  return searched.includes(pin) ? { role, routes: searched } : { role, routes: [...searched, pin], measureOnlyLast: true }
}

function rankAlternatives(
  { role, qualified }: RoleCandidates,
  primary: Route,
  forced: Map<string, number>,
  ctx: EngineContext,
): Alternative[] {
  const reference = forced.get(primary.id)!
  const importance = ctx.goal.roleImportance[role]
  return qualified
    .filter((route) => route.id !== primary.id)
    .map((route, order) => {
      const value = forced.get(route.id)
      // Cut before the search: never invent a margin.
      const delta = value === undefined ? undefined : (value - reference) / importance
      return { route, order, delta }
    })
    .sort((a, b) => (b.delta ?? -Infinity) - (a.delta ?? -Infinity) || a.order - b.order)
    .map(({ route, delta }) => ({
      route,
      tradeOffs: tradeOffsOf(route, primary, role, ctx),
      effect: delta === undefined ? 'not-compared' : delta > 0 ? 'better' : delta < 0 ? 'worse' : 'same',
      closeCall: delta !== undefined && Math.abs(delta) <= CLOSE_CALL_POINTS,
    }))
}

function tradeOffsOf(route: Route, primary: Route, role: AuthorRoleId, ctx: EngineContext): TradeOff[] {
  const fit = routeFit(route, role, ctx) - routeFit(primary, role, ctx)
  const speed = modelOf(route, ctx).capabilities.speed - modelOf(primary, ctx).capabilities.speed
  const [paid, primaryPaid] = [isPaidPerUse(route, ctx), isPaidPerUse(primary, ctx)]
  const result: TradeOff[] = []
  if (fit !== 0) result.push(fit > 0 ? 'stronger-fit' : 'weaker-fit')
  if (speed !== 0) result.push(speed > 0 ? 'faster' : 'slower')
  if (paid && !primaryPaid) result.push('paid-per-use')
  if (!paid && primaryPaid) result.push('no-marginal-cost')
  if (contextTokensOf(route, ctx) >= 2 * contextTokensOf(primary, ctx)) result.push('larger-context')
  if (route.pool !== primary.pool) result.push('other-quota-pool')
  if (route.dispatch === 'manual' && primary.dispatch !== 'manual') result.push('manual-dispatch')
  return result
}

/** One to three reasons. Each one restates something the optimizer actually weighed. */
export function reasonsFor({ candidates, primary, source }: RoleDecision, ctx: EngineContext): Reason[] {
  const { role, qualified } = candidates
  const reasons: Reason[] = source === 'pin' ? [{ kind: 'pinned' }] : []
  const leading = leadingDimension(primary, role, ctx)
  const fit = (r: Route) => routeFit(r, role, ctx)
  const strongest = qualified.reduce((best, r) => (fit(r) > fit(best) ? r : best), qualified[0]!)

  if (qualified.length === 1 && qualified[0] === primary) reasons.push({ kind: 'only-eligible' })
  else if (fit(primary) >= fit(strongest)) reasons.push({ kind: 'best-fit', ...leading })
  else if (qualified.includes(primary)) reasons.push({ kind: 'near-best-fit', ...leading, bestRouteId: strongest.id })
  if (source === 'pin') return reasons.slice(0, 3)

  const { kind } = accessOf(primary, ctx)
  // The smaller model must have won because it costs less, not for its quota or its access.
  const savesUsage =
    fit(strongest) > fit(primary) &&
    utilityOf(primary, role, ctx) > utilityOf(strongest, role, ctx) &&
    modelValue(primary, role, ctx) > modelValue(strongest, role, ctx) &&
    wasteOf(primary, role, ctx) < wasteOf(strongest, role, ctx)
  const timesCheaper = modelTaskCost(strongest, role, ctx) / modelTaskCost(primary, role, ctx)
  // Never call a paid model cheaper than an included one. Local work has no price per task.
  const comparable =
    kind !== 'local' && (kind !== 'api' || isPaidPerUse(strongest, ctx)) && hasKnownCost(primary, ctx) && hasKnownCost(strongest, ctx)
  if (savesUsage && comparable && timesCheaper >= 1.5 && Number.isFinite(timesCheaper)) {
    reasons.push({ kind: 'good-enough', insteadOfRouteId: strongest.id, timesCheaper: Math.round(timesCheaper) })
  }

  // `qualified` is sorted by utility, and the search keeps the first of equal plans. If the
  // top route lost, only quota pressure can explain it.
  const top = qualified[0]!
  if (top.id !== primary.id) {
    reasons.push({ kind: 'spares-quota', pool: top.pool, insteadOfRouteId: top.id })
  }
  const pricier = qualified.find(
    (r) => isPaidPerUse(r, ctx) && fit(r) > fit(primary) && costOf(r, ctx) > costOf(primary, ctx) && utilityOf(r, role, ctx) <= utilityOf(primary, role, ctx),
  )
  if (pricier) reasons.push({ kind: 'avoids-cost', insteadOfRouteId: pricier.id })
  else if (kind !== 'api' && (qualified.some((r) => isPaidPerUse(r, ctx)) || (kind === 'local' && savesUsage))) reasons.push({ kind: 'no-marginal-cost', access: kind })
  return reasons.slice(0, 3)
}
