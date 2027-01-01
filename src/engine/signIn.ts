import { ACCESS_BY_ID, HARNESS_BY_ID, dispatchRule } from '../catalog/index.ts'
import type { Assignment, DispatchRule, HarnessId, OrchestrationPlan, UserSelection } from '../types.ts'

/** Accesses that one tool can only reach by changing its sign-in. */
export interface SharedSignIn {
  /** The tool, as the user knows it. */
  tool: string
  /** In order of use: the tool should start signed in with the first one. */
  accessIds: string[]
  /** Owned, so maybe signed in, but billed per use under a free-only budget. */
  excluded: string[]
  /** Each access can have its own instance of the tool, so no switch is needed. */
  separable: boolean
}

/**
 * Two accesses with the same slot give the harness the same command and model ID, so
 * nothing in a request says which account pays or whose data policy applies.
 */
function signInSlot(rule: DispatchRule, accessId: string): string | null {
  const kind = ACCESS_BY_ID.get(accessId)?.kind
  // Local and custom models have no account to confuse, and a person picks a manual route.
  if (rule.dispatch === 'manual' || kind === undefined || kind === 'local') return null
  return `${rule.instance ?? rule.via}|${rule.modelPrefix ?? ''}`
}

/** One OpenCode key can cover two offers whose models have different names. An agent has one account for all. */
function sameRequest(rule: DispatchRule, a: string, b: string): boolean {
  const names = (id: string) => ACCESS_BY_ID.get(id)!.models.map((m) => m.nativeId)
  return !rule.modelPrefix || names(a).some((name) => names(b).includes(name))
}

/** Read from the catalog, because a route can be missing from the plan for other reasons. */
const overBudget = (accessId: string, { budget }: UserSelection): boolean =>
  budget === 'free-only' && ACCESS_BY_ID.get(accessId)!.kind === 'api'

/**
 * Assignments that use the user's own accounts. A harness with a cloud session runs the
 * orchestrator from its own picker and bill, so that route is only a reference.
 */
export const onOwnAccounts = (assignments: Assignment[], harness: HarnessId): Assignment[] =>
  HARNESS_BY_ID[harness].cloudSession ? assignments.filter((a) => a.role !== 'orchestrator') : assignments

type PlanParts = Pick<OrchestrationPlan, 'assignments' | 'review' | 'protectedLane' | 'selection'>

export function sharedSignIns({ assignments, review, protectedLane, selection }: PlanParts): SharedSignIn[] {
  const harness = HARNESS_BY_ID[selection.harness]
  const own = onOwnAccounts(assignments, selection.harness)
  const used = [
    ...own.map((a) => a.primary),
    ...review.flatMap((r) => r.reviewers.slice(0, 1)),
    ...own.flatMap((a) => a.fallbacks.map((f) => f.route)),
    ...review.flatMap((r) => r.reviewers),
    ...protectedLane,
  ].map((r) => r.accessId)

  const slots = new Map<string, Set<string>>()
  for (const id of [...used, ...selection.accessIds.filter((id) => overBudget(id, selection))]) {
    const slot = signInSlot(dispatchRule(selection.harness, id), id)
    if (slot) slots.set(slot, (slots.get(slot) ?? new Set()).add(id))
  }
  return [...slots.values()].flatMap((slot) => {
    const rule = dispatchRule(selection.harness, [...slot][0]!)
    const ids = [...slot].filter((id) => [...slot].some((other) => other !== id && sameRequest(rule, id, other)))
    const accessIds = ids.filter((id) => used.includes(id))
    const excluded = ids.filter((id) => !used.includes(id))
    if (accessIds.length === 0) return []
    return [{
      tool: rule.instance || rule.dispatch !== 'native' ? rule.via : harness.label,
      accessIds,
      excluded,
      separable: !!harness.multipleSignIns && rule.dispatch === 'native',
    }]
  })
}
