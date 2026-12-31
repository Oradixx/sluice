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
