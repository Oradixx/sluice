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

  if (selection.privacy === 'local-only' && access.kind !== 'local') {
    reasons.push({ kind: 'privacy', policy: 'cloud' })
  } else if (selection.privacy === 'no-training' && !neverTrains(route, ctx)) {
    reasons.push({ kind: 'privacy', policy: access.trainsOnData as 'yes' | 'opt-out' | 'unknown' })
  }

  // Owned subscriptions are already paid for, so "free only" removes pay-per-use alone.
  if (selection.budget === 'free-only' && access.kind === 'api') reasons.push({ kind: 'budget' })

  const have = contextTokensOf(route, ctx)
  const need = ROLE_BY_ID[role].minContext
  if (have < need) reasons.push({ kind: 'context', have, need })

  // The orchestrator is the harness's own main session, so it must run there natively.
  const harness = HARNESS_BY_ID[selection.harness]
  const mustRunNatively = harness.requiresNativeOrchestrator && route.dispatch !== 'native'
  if (role === 'orchestrator' && (mustRunNatively || !sessionAllowed(ctx))) {
    reasons.push({ kind: 'harness', harness: selection.harness })
  }
  return reasons
}

export function isEligible(route: Route, role: RoleId, ctx: EngineContext): boolean {
  return hardExclusions(route, role, ctx).length === 0
}

/**
 * A harness that sends the main session through its own servers can never be local, and
 * needs its own confirmation for "no training". No choice of model changes that.
 */
function sessionAllowed({ selection }: EngineContext): boolean {
  if (!HARNESS_BY_ID[selection.harness].cloudSession || selection.privacy === 'standard') return true
  return selection.privacy === 'no-training' && selection.trainingOptOutIds.includes(selection.harness)
}

/** Local, contractually excluded from training, or an opt-out the user confirmed. "unknown" fails. */
export function neverTrains(route: Route, ctx: EngineContext): boolean {
  const access = accessOf(route, ctx)
  return (
    access.kind === 'local' ||
    access.trainsOnData === 'no' ||
    (access.trainsOnData === 'opt-out' && ctx.selection.trainingOptOutIds.includes(access.id))
  )
}

/** Routes allowed to see sensitive data, whatever the global privacy mode. */
export function protectedLane(ctx: EngineContext): Route[] {
  const { privacy, budget } = ctx.selection
  return ctx.routes.filter((route) => {
    const { kind } = accessOf(route, ctx)
    if (privacy === 'local-only' && kind !== 'local') return false
    if (budget === 'free-only' && kind === 'api') return false
    return neverTrains(route, ctx)
  })
}
