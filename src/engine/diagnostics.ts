import { ACCESS_BY_ID, CATALOG_DATE, CATALOG_STALE_AFTER_DAYS, HARNESS_BY_ID, ROLE_BY_ID } from '../catalog/index.ts'
import type {
  Assignment,
  DiagnosticWarning,
  Dispatch,
  ExclusionReason,
  Family,
  PlanDiagnostics,
  Ratio,
  ReviewMatrixEntry,
  RoleId,
  Route,
  UncoveredRole,
} from '../types.ts'
import { type AssignResult, poolCapacity } from './assign.ts'
import { type EngineContext, entryOf, isPaidPerUse, modelOf } from './context.ts'
import { hardExclusions } from './eligibility.ts'
import { modelLabel, poolLabel, routeLabel } from './explain.ts'
import { onOwnAccounts, sharedSignIns } from './signIn.ts'

const FAMILY_LABEL: Record<Family, string> = {
  anthropic: 'Anthropic', openai: 'OpenAI', google: 'Google', mistral: 'Mistral',
  deepseek: 'DeepSeek', qwen: 'Qwen', meta: 'Meta', other: 'Other',
}
export const familyLabel = (family: Family): string => FAMILY_LABEL[family]

const FILTER_LABEL: Record<ExclusionReason['kind'], string> = {
  privacy: 'privacy setting', budget: 'budget', context: 'context requirement', harness: 'harness', 'quality-floor': 'quality bar',
}

/** Roles that change files, so the review rules apply to nearly all of their work. */
const REVIEWED_ROLES: RoleId[] = ['coding', 'complex', 'design', 'architecture']
/** Quota that a review uses, compared with writing the change. An estimate: nobody publishes it. */
const REVIEW_SHARE = 0.5

const list = (items: string[]): string =>
  items.length < 2 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`
const roleNames = (roles: RoleId[]): string => list(roles.map((r) => ROLE_BY_ID[r].label))
const unique = <T>(items: T[]): T[] => [...new Set(items)]

function ratio<T extends string>(all: T[], ok: (item: T) => boolean): Ratio {
  const missing = all.filter((item) => !ok(item))
  return { count: all.length - missing.length, total: all.length, missing }
}

export interface DiagnosticsInput {
  assignments: Assignment[]
  uncovered: UncoveredRole[]
  review: ReviewMatrixEntry[]
  protectedLane: Route[]
  pins: Pick<AssignResult, 'ineligiblePins' | 'pinsBelowFloor'>
  /** ISO date. Passed in, so the engine stays deterministic. */
  today?: string | undefined
}

const hasOtherQuota = (a: Assignment): boolean => a.fallbacks.some((f) => !f.degraded && !f.sameQuota)

export function diagnose(input: DiagnosticsInput, ctx: EngineContext): PlanDiagnostics {
  const { assignments, review } = input
  const byRole = new Map(assignments.map((a) => [a.role, a]))
  const hasFallback = (a: Assignment | undefined) => a !== undefined && hasOtherQuota(a)

  const byDispatch: Record<Dispatch, number> = { native: 0, 'external-cli': 0, manual: 0 }
  for (const a of assignments) byDispatch[a.primary.dispatch] += 1

  const warnings = collectWarnings(input, ctx)
  return {
    status: warnings.some((w) => w.severity === 'critical') ? 'draft' : 'ready',
    rolesCovered: ratio(ctx.roles, (role) => byRole.has(role)),
    independentReviewCount: ratio(
      review.map((r) => r.authorFamily),
      (family) => review.find((r) => r.authorFamily === family)!.independent,
    ),
    fallbackCoverage: ratio(ctx.roles, (role) => hasFallback(byRole.get(role))),
    enforceableCount: {
      ...ratio(assignments.map((a) => a.role), (role) => byRole.get(role)!.primary.dispatch !== 'manual'),
      byDispatch,
    },
    warnings,
    catalogDate: CATALOG_DATE,
  }
}

function collectWarnings({ assignments, uncovered, review, protectedLane, pins, today }: DiagnosticsInput, ctx: EngineContext): DiagnosticWarning[] {
  const { selection } = ctx
  const harness = HARNESS_BY_ID[selection.harness]
  const warnings: DiagnosticWarning[] = []
  const add = (w: Omit<DiagnosticWarning, 'roles' | 'routeIds'> & Partial<Pick<DiagnosticWarning, 'roles' | 'routeIds'>>) =>
    warnings.push({ roles: [], routeIds: [], ...w })

  // Roles without any route
  if (uncovered.length > 0) {
    const roles = uncovered.map((u) => u.role)
    const kinds = unique(uncovered.flatMap((u) => u.excluded.flatMap((x) => x.reasons.map((r) => r.kind))))
    const harnessOnly = kinds.includes('harness')
    add({
      code: 'ROLE_UNCOVERED',
      severity: 'critical',
      roles,
      message:
        ctx.routes.length === 0
          ? 'Your stack is empty, so no role has a model.'
          : `No route in your stack qualifies for ${roleNames(roles)}.`,
      remedy:
        ctx.routes.length === 0
          ? 'Add at least one subscription, API access or local model.'
          : harnessOnly && roles.every((r) => r === 'orchestrator')
            ? harness.cloudSession
              ? `${harness.label} sends every request through its own servers. ${
                  selection.privacy === 'local-only'
                    ? 'Choose another harness.'
                    : 'Turn on Privacy Mode there and confirm it here, or choose another harness.'
                }`
              : `Choose another harness, or add an access that ${harness.label} runs natively.`
            : `Add an access, or relax your ${list(kinds.map((k) => FILTER_LABEL[k]))}.`,
    })
  }

  // Review
  const reviewSeverity = selection.requireIndependentReview ? 'critical' : 'warning'
  for (const entry of review) {
    const family = familyLabel(entry.authorFamily)
    const shared = { roles: entry.roles as RoleId[], routeIds: entry.reviewers.map((r) => r.id) }
    if (entry.status === 'blocked') {
      const blocked = ctx.routes.filter((r) => r.family !== entry.authorFamily)
      const filters = unique(blocked.flatMap((r) => hardExclusions(r, 'review', ctx).map((x) => FILTER_LABEL[x.kind])))
      add({
        ...shared,
        code: 'REVIEW_BLOCKED_BY_POLICY',
        severity: reviewSeverity,
        message: `${family} work has no independent reviewer, because your ${list(filters)} removes every other family.`,
        remedy: `Relax your ${list(filters)}, or add another family that satisfies it.`,
      })
    } else if (!entry.independent) {
      add({
        ...shared,
        code: 'REVIEW_NOT_INDEPENDENT',
        severity: reviewSeverity,
        message:
          entry.status === 'none'
            ? `Nothing in your stack can review ${family} work.`
            : `${family} work can only be reviewed by another ${family} model.`,
        remedy: 'Add an access from another model family. Until then, review in a fresh context.',
      })
    } else if (entry.weak) {
      add({
        ...shared,
        code: 'REVIEWER_WEAK',
        severity: 'warning',
        message: `The independent reviewer for ${family} work, ${modelLabel(entry.reviewers[0]!)}, is much weaker than your best reviewer.`,
        remedy: `Add a second pass by a ${family} model in a fresh context.`,
      })
    }
  }

  // Resilience
  const exposed = assignments.filter((a) => !hasOtherQuota(a)).map((a) => a.role)
  if (exposed.length > 0) {
    add({
      code: 'NO_FALLBACK',
      severity: 'warning',
      roles: exposed,
      message: `${roleNames(exposed)} ${exposed.length === 1 ? 'has' : 'have'} no equivalent fallback in another quota.`,
      remedy: 'Add another access, so that one exhausted quota does not stop the work.',
    })
  }
  const reviewerOf = (a: Assignment) => review.find((r) => r.authorFamily === a.primary.family)?.reviewers[0]
  const own = onOwnAccounts(assignments, selection.harness)
  const work = own.flatMap((a): { role: RoleId; route: Route; units: number }[] => {
    const { volume } = ROLE_BY_ID[a.role]
    const reviewer = REVIEWED_ROLES.includes(a.role) ? reviewerOf(a) : undefined
    return [
      { role: a.role, route: a.primary, units: volume * entryOf(a.primary, ctx).drain },
      ...(reviewer ? [{ role: 'review' as const, route: reviewer, units: volume * REVIEW_SHARE * entryOf(reviewer, ctx).drain }] : []),
    ]
  })
  for (const pool of unique(work.map((w) => w.route.pool))) {
    const users = work.filter((w) => w.route.pool === pool)
    if (users.reduce((sum, w) => sum + w.units, 0) > poolCapacity(pool, ctx)) {
      add({
        code: 'POOL_OVERCOMMITTED',
        severity: 'warning',
        roles: unique(users.map((w) => w.role)),
        routeIds: unique(users.map((w) => w.route.id)),
        message: `${poolLabel(pool)} may run out of quota under heavy use, reviews included. This is a rough estimate, because most providers do not publish comparable quotas.`,
        remedy: 'Move a high-volume role to another access, or use a larger plan.',
      })
    }
  }

  // Accounts and payments
  const firstReviewers = unique(assignments.flatMap((a) => reviewerOf(a) ?? []))
  const planned = [...own.map((a) => a.primary), ...firstReviewers]
  const alreadyIncluded = [...ctx.accesses.values()].some((a) => a.kind !== 'api')
  const paid = planned.filter((r) => isPaidPerUse(r, ctx))
  if (selection.budget === 'balanced' && alreadyIncluded && paid.length > 0) {
    const roles: RoleId[] = [
      ...own.filter((a) => isPaidPerUse(a.primary, ctx)).map((a) => a.role),
      ...(firstReviewers.some((r) => isPaidPerUse(r, ctx)) ? ['review' as const] : []),
    ]
    add({
      code: 'PAID_PRIMARY',
      severity: 'warning',
      roles,
      routeIds: unique(paid.map((r) => r.id)),
      message: `${roleNames(roles)} ${roles.length === 1 ? 'uses' : 'use'} pay-per-use access from the start, not only as a fallback.`,
      remedy: 'Pin another route to avoid this cost, or set the budget to Free only.',
    })
  }
  for (const { tool, accessIds, excluded, separable } of sharedSignIns({ assignments, review, protectedLane, selection })) {
    const uses = (r: Route) => accessIds.includes(r.accessId)
    // One sign-in can still run the plan while the others only wait as backups.
    const together = unique(planned.filter(uses).map((r) => r.accessId)).length > 1
    const names = (ids: string[]) => list(ids.map((id) => ACCESS_BY_ID.get(id)!.label))
    add({
      code: 'SHARED_SIGN_IN',
      severity: together && !separable ? 'critical' : 'warning',
      roles: own.filter((a) => uses(a.primary) || a.fallbacks.some((f) => uses(f.route))).map((a) => a.role),
      routeIds: unique(ctx.routes.filter(uses).map((r) => r.id)),
      message: `${names([...accessIds, ...excluded.map((x) => x.accessId)])} share one sign-in in ${tool}, so nothing in a request tells them apart.`,
      remedy: separable
        ? `Set up one ${tool} instance for each, and check which account each one uses.`
        : together
          ? 'Remove one of them from your stack, or pin these roles to a single access.'
          : excluded.length > 0
            ? `Sign in with ${names(accessIds)} before you start. ${excluded.map((x) => `${names([x.accessId])} ${x.why === 'training' ? 'may train on your data' : 'bills per use'}.`).join(' ')}`
            : 'Switch the sign-in yourself each time the plan moves between them, or remove one of them from your stack.',
    })
  }
  if (harness.cloudSession && selection.privacy !== 'local-only') {
    add({
      code: 'CLOUD_SESSION',
      severity: 'info',
      message: `${harness.label} sends every request through its own servers, whatever model you pick.`,
      remedy: 'Check that this suits your data, or choose another harness.',
    })
  }

  // Dispatch
  const manualRoles = assignments.filter((a) => a.primary.dispatch === 'manual')
  const manualReviewers = unique(review.flatMap((r) => r.reviewers.slice(0, 1))).filter((r) => r.dispatch === 'manual')
  const handoffs = manualRoles.length + (manualReviewers.length > 0 ? 1 : 0)
  if (handoffs > 0) {
    const roles: RoleId[] = [...manualRoles.map((a) => a.role), ...(manualReviewers.length > 0 ? ['review' as const] : [])]
    add({
      code: 'MANUAL_DISPATCH',
      severity: 'warning',
      roles,
      routeIds: unique([...manualRoles.map((a) => a.primary.id), ...manualReviewers.map((r) => r.id)]),
      message: `${harness.label} cannot launch ${handoffs === 1 ? '1 role' : `${handoffs} roles`}: ${roleNames(roles)}.`,
      remedy: 'Carry the brief and the result between tools yourself, or choose another harness.',
    })
  }

  // Pins
  for (const { role, routeId } of pins.ineligiblePins) {
    add({
      code: 'PIN_INELIGIBLE',
      severity: 'warning',
      roles: [role],
      routeIds: [routeId],
      message: `The route pinned to ${ROLE_BY_ID[role].label} is unavailable under your current constraints, so automatic routing applies.`,
      remedy: 'Restore automatic routing, or restore the access or constraint that the pin needs.',
    })
  }
  for (const { role, route } of pins.pinsBelowFloor) {
    add({
      code: 'PIN_BELOW_FLOOR',
      severity: 'warning',
      roles: [role],
      routeIds: [route.id],
      message: `${routeLabel(route)} is below the quality bar for ${ROLE_BY_ID[role].label}. Your pin still applies.`,
      remedy: 'Restore automatic routing to use a stronger model.',
    })
  }

  // Data policy
  const unconfirmed = [...ctx.accesses.values()].filter(
    (a) => a.kind !== 'local' && a.trainsOnData === 'opt-out' && !selection.trainingOptOutIds.includes(a.id),
  )
  const noProtectedLane = selection.privacy === 'standard' && protectedLane.length === 0
  if (unconfirmed.length > 0 && (selection.privacy === 'no-training' || noProtectedLane)) {
    const names = list(unconfirmed.map((a) => (a.providerId === 'custom' ? poolLabel(a.id) : a.label)))
    add({
      code: 'TRAINING_OPT_OUT_UNCONFIRMED',
      severity: noProtectedLane ? 'info' : 'warning',
      routeIds: ctx.routes.filter((r) => unconfirmed.some((a) => a.id === r.accessId)).map((r) => r.id),
      message: noProtectedLane
        ? 'No route is cleared for sensitive data.'
        : `${names} ${unconfirmed.length === 1 ? 'is' : 'are'} excluded until you confirm that training is turned off.`,
      remedy: `Turn off training in the settings of ${names}, then confirm it here.`,
    })
  }

  const previews = ctx.routes.filter(
    (r) => entryOf(r, ctx).trainingNote && [...planned, ...assignments.flatMap((a) => a.fallbacks.map((f) => f.route)), ...review.flatMap((x) => x.reviewers)].some((x) => x.id === r.id),
  )
  if (selection.privacy === 'no-training' && previews.length > 0) {
    add({
      code: 'PREVIEW_TRAINING',
      severity: 'warning',
      roles: assignments.filter((a) => previews.some((r) => r.id === a.primary.id)).map((a) => a.role),
      routeIds: previews.map((r) => r.id),
      message: unique(previews.map((r) => entryOf(r, ctx).trainingNote!)).join(' '),
      remedy: 'Pin another model if this matters to you.',
    })
  }

  // Evidence
  const inUse = [...assignments.map((a) => a.primary), ...review.flatMap((r) => r.reviewers.slice(0, 1))]
  const uncertain = inUse.filter((r) => modelOf(r, ctx).evidence.ratings.confidence === 'low')
  if (uncertain.length > 0) {
    add({
      code: 'LOW_CONFIDENCE_MODEL',
      severity: 'info',
      roles: assignments.filter((a) => uncertain.includes(a.primary)).map((a) => a.role),
      routeIds: unique(uncertain.map((r) => r.id)),
      message: `Ratings for ${list(unique(uncertain.map(modelLabel)))} have low confidence.`,
      remedy: 'Try a few real tasks before you rely on this routing.',
    })
  }
  if (today && daysBetween(CATALOG_DATE, today) > CATALOG_STALE_AFTER_DAYS) {
    add({
      code: 'CATALOG_STALE',
      severity: 'info',
      message: `The catalog was last verified on ${CATALOG_DATE} and may be outdated.`,
      remedy: 'Check model names and prices before you deploy.',
    })
  }

  const rank = { critical: 0, warning: 1, info: 2 }
  return warnings
    .map((w, order) => ({ w, order }))
    .sort((a, b) => rank[a.w.severity] - rank[b.w.severity] || a.order - b.order)
    .map(({ w }) => w)
}

function daysBetween(from: string, to: string): number {
  return (Date.parse(to) - Date.parse(from)) / 86_400_000
}

