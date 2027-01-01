import { modelLabel } from './engine'
import { classifyTask, SAMPLE_TASKS } from './simulator'
import type { AuthorRoleId, OrchestrationPlan, SimulationResult } from './types'

/**
 * One value, so a run never outlives its plan or points past its last step. The app
 * ignores it as soon as `plan` is no longer the current plan.
 */
export type Playback = { plan: OrchestrationPlan; result: SimulationResult; index: number; playing: boolean; gate?: string | undefined }

export const isCustomTask = (task: string): boolean => task.trim() !== '' && !SAMPLE_TASKS.some((t) => t.text === task)

/** What to simulate to reach this role: a matching sample, or the user's own task with the type of work set. */
export function taskFor(role: AuthorRoleId, current: string): { task: string; work: AuthorRoleId | undefined } {
  if (isCustomTask(current)) return { task: current, work: role }
  if (classifyTask(current).role === role) return { task: current, work: undefined }
  return { task: SAMPLE_TASKS.find((t) => classifyTask(t.text).role === role)?.text ?? current, work: undefined }
}

/** Why the planned primary does not run in this simulation. Null while it does. */
export function primaryOutage(run: SimulationResult, plan: OrchestrationPlan): string | null {
  const { role } = run.classification
  const primary = plan.assignments.find((a) => a.role === role)?.primary
  if (!primary || (run.author && !run.usedFallback)) return null
  // The task stopped before it reached the specialist. Direct work has no such handoff.
  if (!run.orchestrator && role !== 'orchestrator') return null
  if (run.scenario.sensitiveInput && !plan.protectedLane.some((r) => r.id === primary.id)) return 'Not cleared'
  return run.scenario.quotaExhausted ? 'Quota empty' : 'Unavailable'
}

/**
 * - `closed`: the user shut it.
 * - `stopped`: the simulated task cannot use its primary for another reason.
 * - `linked`: another role, hit by the same outage because it uses the same route or quota.
 * - `dry`: no route, so nothing to close.
 */
export type GateState = { kind: 'open' | 'closed' | 'stopped' | 'linked' | 'dry'; reason?: string | undefined }

export function gateState(role: AuthorRoleId, plan: OrchestrationPlan, run?: SimulationResult): GateState {
  const primaryOf = (id: AuthorRoleId) => plan.assignments.find((a) => a.role === id)?.primary
  const primary = primaryOf(role)
  if (!primary) return { kind: 'dry' }
  if (!run) return { kind: 'open' }
  const { primaryUnavailable, quotaExhausted } = run.scenario
  if (role === run.classification.role) {
    // What the user asked of this gate, apart from what the run made of it: quota can stop the
    // water on an open gate. Both hold even if the orchestrator was blocked first.
    const reason = primaryOutage(run, plan) ?? (quotaExhausted ? 'Quota empty' : primaryUnavailable ? 'Unavailable' : undefined)
    return { kind: primaryUnavailable ? 'closed' : reason ? 'stopped' : 'open', reason }
  }
  const down = primaryOf(run.classification.role)
  if (quotaExhausted && primary.pool === down?.pool) return { kind: 'linked', reason: 'Quota empty' }
  if (primaryUnavailable && primary.id === down?.id) return { kind: 'linked', reason: 'Unavailable' }
  return { kind: 'open' }
}

/** What a shut gate leads to, in a few words. A paid orchestrator needs approval before the work too. */
export function takeover({ orchestrator, author, steps }: SimulationResult): string {
  if (!orchestrator || !author) return 'Nobody can take over'
  const asks = steps.some((s) => s.kind !== 'review' && s.askFirst)
  return `${modelLabel(author)} takes over${asks ? ' once you approve the cost' : ''}`
}
