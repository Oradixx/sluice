import { ROLE_BY_ID } from '../catalog/index.ts'
import type { Alternative, AuthorRoleId, ExcludedRoute, Reason, Route, TradeOff } from '../types.ts'
import { type EngineContext, accessOf, contextTokensOf, entryOf, isPaidPerUse, modelOf } from './context.ts'
import { hardExclusions } from './eligibility.ts'
import { byUtility, costOf, hasKnownCost, leadingDimension, modelTaskCost, modelValue, routeFit, utilityOf, wasteOf } from './score.ts'

/** Best-utility routes that always enter the search, whatever their pool. */
const TOP_CANDIDATES = 4
/** Plan-wide margin, out of 10,000, under which two choices are a close call. */
export const CLOSE_CALL_POINTS = 250
/** Drain and capacity are stored ×10, so dividing by 25 equals 4 × overload². */
const OVERLOAD_DIVISOR = 25

/** Plan points lost when a quota carries more than it holds. */
export function overloadOf(units: number, capacity: number): number {
  const over = units - capacity
  return over > 0 ? Math.floor((over * over) / OVERLOAD_DIVISOR) : 0
}

export interface RoleCandidates {
  role: AuthorRoleId
  /** Passed the hard filters. */
  eligible: Route[]
  /** Passed the quality floor too, best utility first. */
  qualified: Route[]
  /** The `qualified` routes that enter the search, in the same order. */
  searched: Route[]
  excluded: ExcludedRoute[]
  /** Quality floor against the whole stack, paid routes included. */
  floor: number
}

export function candidatesFor(role: AuthorRoleId, ctx: EngineContext): RoleCandidates {
  const eligible: Route[] = []
  const excluded: ExcludedRoute[] = []
  for (const route of ctx.routes) {
    const [first, ...rest] = hardExclusions(route, role, ctx)
    if (first) excluded.push({ route, reasons: [first, ...rest] })
    else eligible.push(route)
  }

  const floorOf = (routes: Route[]) => Math.max(...routes.map((r) => routeFit(r, role, ctx))) - ROLE_BY_ID[role].floorSlack
  const floor = floorOf(eligible)
  // A paid API must win on value: owning one never removes an included route from the search.
  const included = ctx.selection.budget === 'balanced' ? eligible.filter((r) => !isPaidPerUse(r, ctx)) : []
  const includedFloor = floorOf(included)
  const qualified: Route[] = []
  for (const route of eligible) {
    const fit = routeFit(route, role, ctx)
    if (fit >= floor || (included.includes(route) && fit >= includedFloor)) qualified.push(route)
    else excluded.push({ route, reasons: [{ kind: 'quality-floor' }] })
  }
  qualified.sort(byUtility(role, ctx))

  const searched = reachable(role, searchCandidates(qualified, ctx), qualified, ctx)
  return { role, eligible, qualified, searched, excluded, floor }
}

// In utility order only a new minimum drain can improve a finite pool's contribution.
function searchCandidates(qualified: Route[], ctx: EngineContext): Route[] {
  const minimum = new Map<string, number>()
  let unlimited = false
  return qualified.filter((route, index) => {
    const top = index < TOP_CANDIDATES
    if (poolCapacity(route.pool, ctx) === Infinity) {
      const first = !unlimited
      unlimited = true
      return top || first
    }
    const drain = entryOf(route, ctx).drain
    if (drain >= (minimum.get(route.pool) ?? Infinity)) return top
    minimum.set(route.pool, drain)
    return true
  })
}

/**
 * Keeps the search short with a very large stack, without changing its result. Once a route
 * has as many better quotas above it as the plan has roles, the other roles leave one of them
 * unused. The route above it keeps its full value there, so this one can never win.
 */
function reachable(role: AuthorRoleId, routes: Route[], qualified: Route[], ctx: EngineContext): Route[] {
  const alone = new Map(routes.map((r) => [r, valueAlone(r, role, ctx)]))
  const above = new Set<string>()
  const kept = new Set(qualified.slice(0, TOP_CANDIDATES))
  for (const route of [...routes].sort((a, b) => alone.get(b)! - alone.get(a)!)) {
    if (above.size >= ctx.roles.length) break
    above.add(route.pool)
    kept.add(route)
  }
  return routes.filter((r) => kept.has(r))
}

/** Plan points that a route brings to a role when no other role uses its quota. */
function valueAlone(route: Route, role: AuthorRoleId, ctx: EngineContext): number {
  const units = ROLE_BY_ID[role].volume * entryOf(route, ctx).drain
  return ctx.goal.roleImportance[role] * utilityOf(route, role, ctx) - overloadOf(units, poolCapacity(route.pool, ctx))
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
  // Visit single-choice slots first so pinned load tightens the bound without changing tie-break order.
  const covered = slots.filter((s) => s.routes.length > 0)
  const active = [...covered.filter((s) => s.routes.length === 1), ...covered.filter((s) => s.routes.length > 1)]
  const pools = [...new Set(active.flatMap((s) => s.routes.map((r) => r.pool)))]
  const capacity = pools.map((pool) => poolCapacity(pool, ctx))
  const load = pools.map(() => 0)

  const value = active.map((s) => s.routes.map((r) => ctx.goal.roleImportance[s.role] * utilityOf(r, s.role, ctx)))
  const drain = active.map((s) => s.routes.map((r) => ROLE_BY_ID[s.role].volume * entryOf(r, ctx).drain))
  const poolIndex = active.map((s) => s.routes.map((r) => pools.indexOf(r.pool)))
  const forced = active.map((s) => s.routes.map(() => -Infinity))
  const current = active.map(() => 0)
  const overload = (p: number, units: number): number => overloadOf(units, capacity[p]!)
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

  const beatsIncumbent = (depth: number, bound: number, pickable: boolean, tops: number[], limits: number[][]): boolean => {
    if (pickable && bound > best) return true
    for (let i = 0; i < depth; i++) if (bound > forced[i]![current[i]!]!) return true
    for (let i = depth; i < active.length; i++) {
      const slack = bound - tops[i]!
      for (let j = 0; j < limits[i]!.length; j++) if (slack + limits[i]![j]! > forced[i]![j]!) return true
    }
    return false
  }

  // Reuse scratch space: each bound is consumed before descending.
  const tight = ceiling.map((row) => [...row])
  const tops = [...maxValue]
  const canImprove = (depth: number, score: number, pickable: boolean): boolean => {
    if (!beatsIncumbent(depth, score + remaining[depth]!, pickable, maxValue, ceiling)) return false
    if (active.length - depth < 2) return true

    // Before flooring, convexity makes each later marginal cost at least its
    // cost at the current load. Flooring both endpoints changes each difference
    // by less than one, so even after both roundings extra - 2 is a lower bound.
    let bound = score
    for (let i = depth; i < active.length; i++) {
      let top = -Infinity
      for (let j = 0; j < value[i]!.length; j++) {
        const p = poolIndex[i]![j]!
        const extra = overload(p, load[p]! + drain[i]![j]!) - penalty(p)
        const limit = value[i]![j]! - Math.max(0, extra - 2)
        tight[i]![j] = limit
        top = Math.max(top, limit)
      }
      tops[i] = top
      bound += top
    }
    return beatsIncumbent(depth, bound, pickable, tops, tight)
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
    if (!canImprove(depth, score, pickable)) return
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

export const poolCapacity = (pool: string, ctx: EngineContext): number => ctx.capacity.get(pool) ?? Infinity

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
  const known = (r: Route) => hasKnownCost(r, role, ctx)
  const taskCost = (r: Route) => modelTaskCost(r, role, ctx)
  const ratio = taskCost(strongest) / taskCost(primary)
  // Never call a paid model cheaper than an included one. Local work has no price per task.
  const comparable =
    kind !== 'local' && (kind !== 'api' || isPaidPerUse(strongest, ctx)) && known(primary) && known(strongest)
  if (savesUsage && comparable && ratio >= 1.5 && Number.isFinite(ratio)) {
    const timesCheaper = ratio < 3 ? Math.round(ratio * 10) / 10 : Math.round(ratio)
    reasons.push({ kind: 'good-enough', insteadOfRouteId: strongest.id, timesCheaper })
  }

  // `qualified` is sorted by utility, and the search keeps the first of equal plans. If the
  // top route lost, only quota pressure can explain it.
  const top = qualified[0]!
  if (top.id !== primary.id) {
    reasons.push({ kind: 'spares-quota', pool: top.pool, insteadOfRouteId: top.id })
  }
  const pricier = qualified.find(
    (r) => isPaidPerUse(r, ctx) && fit(r) > fit(primary) && costOf(r, ctx) > costOf(primary, ctx) &&
      utilityOf(r, role, ctx) <= utilityOf(primary, role, ctx) &&
      (kind !== 'api' || (known(primary) && known(r) && taskCost(primary) < taskCost(r))),
  )
  if (pricier) reasons.push({ kind: 'avoids-cost', insteadOfRouteId: pricier.id })
  else if (kind !== 'api' && (qualified.some((r) => isPaidPerUse(r, ctx)) || (kind === 'local' && savesUsage))) reasons.push({ kind: 'no-marginal-cost', access: kind })
  return reasons.slice(0, 3)
}
