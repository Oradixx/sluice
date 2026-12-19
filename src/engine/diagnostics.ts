import { CATALOG_DATE, CATALOG_STALE_AFTER_DAYS, HARNESS_BY_ID, ROLE_BY_ID } from '../catalog/index.ts'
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
import { type EngineContext, entryOf, modelOf } from './context.ts'
import { hardExclusions } from './eligibility.ts'
import { modelLabel, poolLabel, routeLabel } from './explain.ts'

const FAMILY_LABEL: Record<Family, string> = {
  anthropic: 'Anthropic', openai: 'OpenAI', google: 'Google', mistral: 'Mistral',
  deepseek: 'DeepSeek', qwen: 'Qwen', meta: 'Meta', other: 'Other',
}
export const familyLabel = (family: Family): string => FAMILY_LABEL[family]

const FILTER_LABEL: Record<ExclusionReason['kind'], string> = {
  privacy: 'privacy setting', budget: 'budget', context: 'context requirement', harness: 'harness', 'quality-floor': 'quality bar',
}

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

export function diagnose(input: DiagnosticsInput, ctx: EngineContext): PlanDiagnostics {
  const { assignments, review } = input
  const byRole = new Map(assignments.map((a) => [a.role, a]))
  const hasFallback = (a: Assignment | undefined) => a?.fallbacks.some((f) => !f.degraded) ?? false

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
            ? `Choose another harness, or add an access that ${HARNESS_BY_ID[selection.harness].label} runs natively.`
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
  const exposed = assignments.filter((a) => !a.fallbacks.some((f) => !f.degraded)).map((a) => a.role)
  if (exposed.length > 0) {
    add({
      code: 'NO_FALLBACK',
      severity: 'warning',
      roles: exposed,
      message: `${roleNames(exposed)} ${exposed.length === 1 ? 'has' : 'have'} no equivalent fallback in another quota.`,
      remedy: 'Add another access, so that one exhausted quota does not stop the work.',
    })
  }
  for (const pool of unique(assignments.map((a) => a.primary.pool))) {
    const users = assignments.filter((a) => a.primary.pool === pool)
    const load = users.reduce((sum, a) => sum + ROLE_BY_ID[a.role].volume * entryOf(a.primary, ctx).drain, 0)
    if (load > poolCapacity(pool, ctx)) {
      add({
        code: 'POOL_OVERCOMMITTED',
        severity: 'warning',
        roles: users.map((a) => a.role),
        routeIds: unique(users.map((a) => a.primary.id)),
        message: `${poolLabel(pool)} may run out of quota under heavy use. This is a rough estimate, because providers do not publish comparable quotas.`,
        remedy: 'Move a high-volume role to another access, or use a larger plan.',
      })
    }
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
      message: `${HARNESS_BY_ID[selection.harness].label} cannot launch ${handoffs === 1 ? '1 role' : `${handoffs} roles`}: ${roleNames(roles)}.`,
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

