import { DIMS, GOAL_BY_ID, ROLE_BY_ID, blendedPrice } from '../catalog/index.ts'
import type { BudgetMode, Dim, GoalId, ModelSpec, Rating, RoleId, Route } from '../types.ts'
import { type EngineContext, compareIds, entryOf, modelOf } from './context.ts'

/** Internal points, 0–10,000. They never reach the plan, the UI or an export. */
export type Points = number

const weightCache = new Map<string, Record<Dim, number>>()

/** Role weights after the goal multipliers, renormalized to exactly 100 (largest remainder). */
export function roleWeights(role: RoleId, goalId: GoalId): Record<Dim, number> {
  const key = `${goalId}/${role}`
  const cached = weightCache.get(key)
  if (cached) return cached

  const { dimensionMultiplier } = GOAL_BY_ID[goalId]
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
  weightCache.set(key, result)
  return result
}

export function fitOf(model: ModelSpec, role: RoleId, goalId: GoalId): Points {
  const weights = roleWeights(role, goalId)
  return DIMS.reduce((sum, dim) => sum + weights[dim] * model.capabilities[dim] * 20, 0)
}

/** Percentage of the cost penalty that applies. */
const BUDGET_FACTOR: Record<BudgetMode, number> = { 'free-only': 0, balanced: 100, performance: 25 }

export const costOf = (route: Route, ctx: EngineContext): Points =>
  Math.round((entryOf(route, ctx).costPenalty * BUDGET_FACTOR[ctx.selection.budget]) / 100)

export const routeFit = (route: Route, role: RoleId, ctx: EngineContext): Points =>
  fitOf(modelOf(route, ctx), role, ctx.goal.id)

export const utilityOf = (route: Route, role: RoleId, ctx: EngineContext): Points =>
  routeFit(route, role, ctx) - costOf(route, ctx)

/** Lower price, then speed, then route ID. */
export function tieBreak(a: Route, b: Route, ctx: EngineContext): number {
  const [ma, mb] = [modelOf(a, ctx), modelOf(b, ctx)]
  return (
    blendedPrice(ma.pricing) - blendedPrice(mb.pricing) ||
    mb.capabilities.speed - ma.capabilities.speed ||
    compareIds(a.id, b.id)
  )
}

export const byUtility = (role: RoleId, ctx: EngineContext) => (a: Route, b: Route) =>
  utilityOf(b, role, ctx) - utilityOf(a, role, ctx) || tieBreak(a, b, ctx)

/** The dimension that contributes most to this model's fit. */
export function leadingDimension(route: Route, role: RoleId, ctx: EngineContext): { dimension: Dim; rating: Rating } {
  const weights = roleWeights(role, ctx.goal.id)
  const { capabilities } = modelOf(route, ctx)
  const dimension = DIMS.reduce((best, dim) =>
    weights[dim] * capabilities[dim] > weights[best] * capabilities[best] ? dim : best,
  )
  return { dimension, rating: capabilities[dimension] }
}
