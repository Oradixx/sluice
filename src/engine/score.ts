import { DIMS, ROLE_BY_ID, blendedPrice } from '../catalog/index.ts'
import { customKey } from '../catalog/custom.ts'
import type { BudgetMode, Confidence, Dim, Effort, GoalProfile, ModelSpec, Rating, RoleId, Route } from '../types.ts'
import { type EngineContext, accessOf, compareIds, entryOf, isPaidPerUse, modelOf } from './context.ts'
import { EFFORT_ORDER, effortFor } from './effort.ts'
import { isEligible } from './eligibility.ts'

/** Internal points, 0–10,000. They never reach the plan, the UI or an export. */
export type Points = number

type Measure = (route: Route, role: RoleId, ctx: EngineContext) => number

function perPlan(measure: Measure): Measure {
  const plans = new WeakMap<EngineContext, Map<RoleId, Map<string, number>>>()
  return (route, role, ctx) => {
    let roles = plans.get(ctx)
    if (!roles) plans.set(ctx, (roles = new Map()))
    let values = roles.get(role)
    if (!values) roles.set(role, (values = new Map()))
    let value = values.get(route.id)
    if (value === undefined) values.set(route.id, (value = measure(route, role, ctx)))
    return value
  }
}

const weightCache = new WeakMap<GoalProfile, Map<RoleId, Record<Dim, number>>>()

/** Role weights after the goal multipliers, renormalized to exactly 100 (largest remainder). */
export function roleWeights(role: RoleId, goal: GoalProfile): Record<Dim, number> {
  let weights = weightCache.get(goal)
  if (!weights) weightCache.set(goal, (weights = new Map()))
  const cached = weights.get(role)
  if (cached) return cached

  const { dimensionMultiplier } = goal
  const raw = DIMS.map((dim) => ROLE_BY_ID[role].weights[dim] * (dimensionMultiplier[dim] ?? 1))
  const total = raw.reduce((sum, w) => sum + w, 0)
  const exact = raw.map((w) => (w * 100) / total)
  const floors = exact.map(Math.floor)
  let left = 100 - floors.reduce((sum, w) => sum + w, 0)
  const byRemainder = exact.map((w, i) => ({ i, rest: w - Math.floor(w) })).sort((a, b) => b.rest - a.rest || a.i - b.i)
  for (const { i } of byRemainder) {
    if (left-- <= 0) break
    floors[i]! += 1
  }
  const result = Object.fromEntries(DIMS.map((dim, i) => [dim, floors[i]!])) as Record<Dim, number>
  weights.set(role, result)
  return result
}

export function fitOf(model: ModelSpec, role: RoleId, goal: GoalProfile): Points {
  const weights = roleWeights(role, goal)
  return DIMS.reduce((sum, dim) => sum + weights[dim] * model.capabilities[dim] * 20, 0)
}

// ------------------------------------------------------- cost-effectiveness

/** Points for each doubling of the cost per task. */
const POINTS_PER_DOUBLING = 250
/**
 * Points. Paying per use for light work buys no useful quality, so an included model that
 * is good enough wins, unless its quota is already overloaded. Demanding work gets half:
 * with none, light work would push it out of a tight quota and onto the paid API, where it
 * costs more. With as much, a free but weaker model would replace the flagship.
 */
const PAID_LIGHT_WORK = 1000
const PAID_DEMANDING_WORK = 500
/** USD. Below this, a cheaper model saves nothing worth a weaker result. */
const NEGLIGIBLE_TASK_COST = 0.2
/** Median cost relative to medium effort, for efforts nobody measured. */
const EFFORT_SCALE: Record<Effort, number> = { low: 0.4, medium: 1, high: 2, max: 6 }
/** Median cost per task at medium effort, divided by the blended token price. */
const TASK_PER_TOKEN_PRICE = 0.3
/** Catalog median, for a custom subscription whose price is unknown. */
const UNKNOWN_TASK_COST = 0.9

/**
 * Rating that is enough for this role. Light work does not need a frontier model, so
 * routing it to one only burns quota. The best model still counts in full when the goal
 * puts the role first, or when the user asks for performance.
 */
export function enoughFor(role: RoleId, ctx: EngineContext): Rating {
  return ctx.selection.budget === 'performance' || ctx.goal.roleImportance[role] >= 5 ? 5 : ROLE_BY_ID[role].enough
}

/**
 * Fit when ratings above `enough` add nothing. A rating below it counts double, so a low
 * price never makes up for a model that is too weak. Speed always counts as it is.
 */
function usefulFit(route: Route, role: RoleId, ctx: EngineContext): Points {
  const enough = enoughFor(role, ctx)
  if (enough === 5) return routeFit(route, role, ctx)
  const weights = roleWeights(role, ctx.goal)
  const { capabilities } = modelOf(route, ctx)
  const useful = (dim: Dim) => (dim === 'speed' ? capabilities[dim] : enough - 2 * Math.max(0, enough - capabilities[dim]))
  return DIMS.reduce((sum, dim) => sum + weights[dim] * useful(dim) * 20, 0)
}

/**
 * Estimated USD per task at API prices, whatever the access. Measured at the effort
 * closest to the one this role uses, else derived from the token price.
 */
export function modelTaskCost(route: Route, role: RoleId, ctx: EngineContext): number {
  const { taskCost = {}, pricing } = modelOf(route, ctx)
  const effort = effortFor(route, role, ctx)
  const distance = (e: Effort) => Math.abs(EFFORT_ORDER.indexOf(e) - EFFORT_ORDER.indexOf(effort))
  const [known] = EFFORT_ORDER.filter((e) => taskCost[e]).sort((a, b) => distance(a) - distance(b))
  if (known) return taskCost[known]! * (EFFORT_SCALE[effort] / EFFORT_SCALE[known])
  return (pricing ? blendedPrice(pricing) * TASK_PER_TOKEN_PRICE : UNKNOWN_TASK_COST) * EFFORT_SCALE[effort]
}

// Extrapolated benchmark costs are useful for ranking, never for quoting a ratio.
export function hasKnownCost(route: Route, role: RoleId, ctx: EngineContext): boolean {
  const custom = ctx.selection.customModels.find((c) => customKey(c.id) === route.accessId)
  if (custom) return false
  const effort = effortFor(route, role, ctx)
  const { taskCost, estimatedCost } = modelOf(route, ctx)
  return taskCost?.[effort] !== undefined && !estimatedCost?.includes(effort)
}

function effectiveBurn(route: Route, role: RoleId, ctx: EngineContext): number {
  const access = accessOf(route, ctx)
  if (access.kind === 'local') return 0
  const quotaFactor = access.separateQuotas?.find((q) => q.pool === route.pool)?.drainFactor ?? 1
  return modelTaskCost(route, role, ctx) * quotaFactor * (entryOf(route, ctx).quotaRate ?? 1)
}

/** Count half doublings, with a gentler penalty where quality matters most. */
export function wasteOf(route: Route, role: RoleId, ctx: EngineContext): Points {
  if (ctx.selection.budget === 'performance') return 0
  const cost = effectiveBurn(route, role, ctx)
  const doublings = Math.log2(Math.max(cost, NEGLIGIBLE_TASK_COST) / NEGLIGIBLE_TASK_COST)
  const points = enoughFor(role, ctx) === 5 ? 100 : POINTS_PER_DOUBLING
  return (Math.round(2 * doublings) * points) / 2
}

function payPerUsePenalty(route: Route, role: RoleId, ctx: EngineContext): Points {
  if (ctx.selection.budget === 'performance' || accessOf(route, ctx).kind !== 'api') return 0
  return enoughFor(role, ctx) === 5 ? PAID_DEMANDING_WORK : PAID_LIGHT_WORK
}

/** Percentage of the cost penalty that applies. */
const BUDGET_FACTOR: Record<BudgetMode, number> = { 'free-only': 0, balanced: 100, performance: 25 }

export const costOf = (route: Route, ctx: EngineContext): Points =>
  Math.round((entryOf(route, ctx).costPenalty * BUDGET_FACTOR[ctx.selection.budget]) / 100)

export const routeFit = perPlan((route, role, ctx): Points => fitOf(modelOf(route, ctx), role, ctx.goal))

/** What the model is worth for this role, before the price of the access. */
export const modelValue = (route: Route, role: RoleId, ctx: EngineContext): Points =>
  usefulFit(route, role, ctx) - wasteOf(route, role, ctx)

/** Margin, out of 10,000, under which two choices are a close call. */
export const CLOSE_CALL_POINTS = 250

const pricedUtility = perPlan(
  (route, role, ctx): Points => modelValue(route, role, ctx) - costOf(route, ctx) - payPerUsePenalty(route, role, ctx),
)

/** Between equals, the model whose ratings have more measurements behind them. */
const CONFIDENCE: Confidence[] = ['high', 'medium', 'low']
const doubt = (route: Route, ctx: EngineContext): number => CONFIDENCE.indexOf(modelOf(route, ctx).evidence.ratings.confidence)
/** Mechanical work goes to the cheapest model that can do it, even one that few boards measured. */
const priceBeforeEvidence = (role: RoleId): boolean => role === 'mechanical'

interface Rival {
  route: Route
  doubt: number
  fit: Points
  useful: Points
  value: Points
}

const rivalCache = new WeakMap<EngineContext, Map<RoleId, Rival[]>>()

/** Every route with unsure ratings that can take this role, most valuable first. */
function unsureRoutes(role: RoleId, ctx: EngineContext): Rival[] {
  let roles = rivalCache.get(ctx)
  if (!roles) rivalCache.set(ctx, (roles = new Map()))
  let rivals = roles.get(role)
  if (!rivals) {
    rivals = ctx.routes
      .filter((r) => doubt(r, ctx) > 0 && isEligible(r, role, ctx))
      .map((route) => ({
        route, doubt: doubt(route, ctx), fit: routeFit(route, role, ctx), useful: usefulFit(route, role, ctx), value: pricedUtility(route, role, ctx),
      }))
      .sort((a, b) => b.value - a.value)
    roles.set(role, rivals)
  }
  return rivals
}

/**
 * Value of a route for a role. Most task costs are extrapolated, so a lead that comes from the
 * price alone and stays within the margin of a close call proves nothing. A model that is as good
 * for the role, on better evidence, is then worth as much as the cheaper one, and `tieBreak`
 * prefers it. It must not add a bill or a manual handoff, nor be an outdated model.
 *
 * Cached per plan, because sorting the candidates asks for the same values many times.
 */
export const utilityOf = perPlan((route, role, ctx): Points => {
  const own = pricedUtility(route, role, ctx)
  const level = doubt(route, ctx)
  const { supersededBy, deprecated } = modelOf(route, ctx)
  if (priceBeforeEvidence(role) || level === CONFIDENCE.length - 1 || supersededBy || deprecated) return own
  const fit = routeFit(route, role, ctx)
  const useful = usefulFit(route, role, ctx)
  for (const rival of unsureRoutes(role, ctx)) {
    if (rival.value <= own) break
    if (rival.value - own > CLOSE_CALL_POINTS || rival.doubt <= level || rival.fit > fit || rival.useful > useful) continue
    if (route.dispatch === 'manual' && rival.route.dispatch !== 'manual') continue
    if (isPaidPerUse(route, ctx) && !isPaidPerUse(rival.route, ctx)) continue
    return rival.value
  }
  return own
})

/** Cost per task in doublings, for the tie-break only. */
const costBucket = perPlan((route, role, ctx) => Math.round(Math.log2(Math.max(effectiveBurn(route, role, ctx), NEGLIGIBLE_TASK_COST))))

export function tieBreak(a: Route, b: Route, role: RoleId, ctx: EngineContext): number {
  const [ma, mb] = [modelOf(a, ctx), modelOf(b, ctx)]
  const price = (r: Route, m: ModelSpec) =>
    accessOf(r, ctx).kind === 'local' ? 0 : m.pricing ? blendedPrice(m.pricing) : Infinity
  const pa = price(a, ma)
  const pb = price(b, mb)
  const evidence = doubt(a, ctx) - doubt(b, ctx)
  return (
    Number(!!ma.deprecated) - Number(!!mb.deprecated) ||
    Number(!!ma.supersededBy) - Number(!!mb.supersededBy) ||
    Number(a.dispatch === 'manual') - Number(b.dispatch === 'manual') ||
    Number(isPaidPerUse(a, ctx)) - Number(isPaidPerUse(b, ctx)) ||
    (priceBeforeEvidence(role) ? 0 : evidence) ||
    costOf(a, ctx) - costOf(b, ctx) ||
    costBucket(a, role, ctx) - costBucket(b, role, ctx) ||
    Number(b.dispatch === 'native') - Number(a.dispatch === 'native') ||
    mb.capabilities.speed - ma.capabilities.speed ||
    evidence ||
    (pa === pb ? 0 : pa - pb) ||
    // Same model, same cost: one company fewer between the user and the model.
    Number(!!accessOf(a, ctx).gateway) - Number(!!accessOf(b, ctx).gateway) ||
    compareIds(a.id, b.id)
  )
}

export const byUtility = (role: RoleId, ctx: EngineContext) => (a: Route, b: Route) =>
  utilityOf(b, role, ctx) - utilityOf(a, role, ctx) ||
  // Equally useful and equally cheap: take the stronger model.
  (enoughFor(role, ctx) === 5 ? 0 : routeFit(b, role, ctx) - routeFit(a, role, ctx)) ||
  tieBreak(a, b, role, ctx)

/** The dimension that contributes most to this model's fit. */
export function leadingDimension(route: Route, role: RoleId, ctx: EngineContext): { dimension: Dim; rating: Rating } {
  const weights = roleWeights(role, ctx.goal)
  const { capabilities } = modelOf(route, ctx)
  const dimension = DIMS.reduce((best, dim) =>
    weights[dim] * capabilities[dim] > weights[best] * capabilities[best] ? dim : best,
  )
  return { dimension, rating: capabilities[dimension] }
}
