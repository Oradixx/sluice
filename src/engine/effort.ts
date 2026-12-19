import { ROLE_BY_ID } from '../catalog/index.ts'
import type { Effort, RoleId, Route } from '../types.ts'
import { type EngineContext, modelOf } from './context.ts'

const ORDER: Effort[] = ['low', 'medium', 'high', 'max']

/** Lowest supported level that meets the target, else the highest supported one. */
export function clampEffort(target: Effort, supported: readonly Effort[]): Effort {
  const ordered = ORDER.filter((e) => supported.includes(e))
  return ordered.find((e) => ORDER.indexOf(e) >= ORDER.indexOf(target)) ?? ordered.at(-1) ?? target
}

export function targetEffort(role: RoleId, ctx: EngineContext): Effort {
  const index = ORDER.indexOf(ROLE_BY_ID[role].baseEffort) + (ctx.goal.effortShift[role] ?? 0)
  return ORDER[Math.min(ORDER.length - 1, Math.max(0, index))]!
}

export const effortFor = (route: Route, role: RoleId, ctx: EngineContext): Effort =>
  clampEffort(targetEffort(role, ctx), modelOf(route, ctx).efforts)
