import type { AccessKind, Fallback, Route, UserSelection } from '../types.ts'
import type { RoleCandidates } from './assign.ts'
import { type EngineContext, accessOf } from './context.ts'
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
  for (const route of [...qualified, ...belowFloor]) {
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

export function mustAskFirst(kind: AccessKind, { budget, allowPaidFallback }: UserSelection): boolean {
  return kind === 'api' && (budget !== 'performance' || !allowPaidFallback)
}
