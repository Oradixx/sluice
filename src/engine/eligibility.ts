import { HARNESS_BY_ID, ROLE_BY_ID } from '../catalog/index.ts'
import type { ExclusionReason, RoleId, Route } from '../types.ts'
import { type EngineContext, accessOf, contextTokensOf } from './context.ts'

/**
 * Hard filters. Nothing relaxes them: not a pin, not family diversity.
 * The quality floor is separate because it depends on the other candidates.
 */
export function hardExclusions(route: Route, role: RoleId, ctx: EngineContext): ExclusionReason[] {
  const { selection } = ctx
  const access = accessOf(route, ctx)
  const reasons: ExclusionReason[] = []

  // Owned subscriptions are already paid for, so "free only" removes pay-per-use alone.
  if (selection.budget === 'free-only' && access.kind === 'api') reasons.push({ kind: 'budget' })

  const have = contextTokensOf(route, ctx)
  const need = ROLE_BY_ID[role].minContext
  if (have < need) reasons.push({ kind: 'context', have, need })

  // The orchestrator is the harness's own main session, so it must run there natively.
  const harness = HARNESS_BY_ID[selection.harness]
  if (role === 'orchestrator' && harness.requiresNativeOrchestrator && route.dispatch !== 'native') {
    reasons.push({ kind: 'harness', harness: selection.harness })
  }
  return reasons
}

export function isEligible(route: Route, role: RoleId, ctx: EngineContext): boolean {
  return hardExclusions(route, role, ctx).length === 0
}
