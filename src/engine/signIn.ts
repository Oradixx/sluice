import { ACCESS_BY_ID, HARNESS_BY_ID, dispatchRule } from '../catalog/index.ts'
import type { HarnessId, OrchestrationPlan } from '../types.ts'

/** Accesses that one tool can only reach by changing its sign-in. */
export interface SharedSignIn {
  /** The tool, as the user knows it. */
  tool: string
  /** In order of use: the tool should be signed in with the first one. */
  accessIds: string[]
  /** Owned, and maybe signed in, but ruled out by "no training". */
  excludedIds: string[]
}

/**
 * Two accesses with the same slot give the harness the same command and model ID, so
 * nothing in a request says which account pays or whose data policy applies.
 */
function signInSlot(harness: HarnessId, accessId: string): string | null {
  const rule = dispatchRule(harness, accessId)
  // Local and custom models have no account to confuse, and a person picks a manual route.
  if (rule.dispatch === 'manual' || ACCESS_BY_ID.get(accessId)?.kind === 'local' || !ACCESS_BY_ID.has(accessId)) return null
  return `${rule.instance ?? rule.via}|${rule.modelPrefix ?? ''}`
}

export const sharesSignIn = (harness: HarnessId, a: string, b: string): boolean =>
  a !== b && signInSlot(harness, a) !== null && signInSlot(harness, a) === signInSlot(harness, b)

type PlanParts = Pick<OrchestrationPlan, 'assignments' | 'review' | 'protectedLane' | 'selection'>

export function sharedSignIns({ assignments, review, protectedLane, selection }: PlanParts): SharedSignIn[] {
  const { harness, privacy } = selection
  const used = [
    ...assignments.map((a) => a.primary),
    ...review.flatMap((r) => r.reviewers.slice(0, 1)),
    ...assignments.flatMap((a) => a.fallbacks.map((f) => f.route)),
    ...review.flatMap((r) => r.reviewers),
    ...protectedLane,
  ].map((r) => r.accessId)
  const excluded = privacy === 'no-training' ? selection.accessIds.filter((id) => !protectedLane.some((r) => r.accessId === id)) : []

  const slots = new Map<string, Set<string>>()
  for (const id of [...used, ...excluded]) {
    const slot = signInSlot(harness, id)
    if (slot) slots.set(slot, (slots.get(slot) ?? new Set()).add(id))
  }
  return [...slots.values()].flatMap((ids) => {
    const accessIds = [...ids].filter((id) => used.includes(id))
    const excludedIds = [...ids].filter((id) => !used.includes(id))
    if (ids.size < 2 || accessIds.length === 0) return []
    const rule = dispatchRule(harness, accessIds[0]!)
    return [{ tool: rule.instance || rule.dispatch !== 'native' ? rule.via : HARNESS_BY_ID[harness].label, accessIds, excludedIds }]
  })
}
