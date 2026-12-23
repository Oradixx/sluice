import { ROLE_BY_ID } from '../catalog/index.ts'
import type { Effort, OrchestrationPlan, RoleId, Route } from '../types.ts'
import { type EngineContext, buildContext, modelOf } from './context.ts'

export const EFFORT_ORDER: Effort[] = ['low', 'medium', 'high', 'max']

/** Lowest supported level that meets the target, else the highest supported one. */
export function clampEffort(target: Effort, supported: readonly Effort[]): Effort {
  const ordered = EFFORT_ORDER.filter((e) => supported.includes(e))
  return ordered.find((e) => EFFORT_ORDER.indexOf(e) >= EFFORT_ORDER.indexOf(target)) ?? ordered.at(-1) ?? target
}

export function targetEffort(role: RoleId, ctx: EngineContext): Effort {
  const index = EFFORT_ORDER.indexOf(ROLE_BY_ID[role].baseEffort) + (ctx.goal.effortShift[role] ?? 0)
  return EFFORT_ORDER[Math.min(EFFORT_ORDER.length - 1, Math.max(0, index))]!
}

export const effortFor = (route: Route, role: RoleId, ctx: EngineContext): Effort =>
  clampEffort(targetEffort(role, ctx), modelOf(route, ctx).efforts)

/** For a route the plan did not assign, such as a replacement in a simulation. */
export const effortOn = (plan: OrchestrationPlan, route: Route, role: RoleId): Effort =>
  effortFor(route, role, buildContext(plan.selection))
