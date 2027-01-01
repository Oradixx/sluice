import { HARNESS_BY_ID, ROLE_BY_ID, SAFE_MODEL_ID_PATTERN, dispatchRule } from '../catalog/index.ts'
import { accessLabel, effortLabel, protectedReviewers, sharedSignIns } from '../engine/index.ts'
import type { AuthorRoleId, DispatchRule, Effort, HarnessSpec, OrchestrationPlan, Route } from '../types.ts'

export const SKILL_NAME = 'sluice-setup'
export const MARKER_END = '<!-- sluice:end -->'
export const markerStart = (catalogDate: string): string => `<!-- sluice:start v1 catalog=${catalogDate} -->`

export const harnessOf = (plan: OrchestrationPlan): HarnessSpec => HARNESS_BY_ID[plan.selection.harness]
/** Generic stands for any agent that reads `AGENTS.md`, so its label names no tool. */
export const agentName = (harness: HarnessSpec): string => (harness.id === 'generic' ? 'your agent' : harness.label)
export const ruleOf = (route: Route, plan: OrchestrationPlan): DispatchRule => dispatchRule(plan.selection.harness, route.accessId)

/**
 * Model ID as the harness expects it. Exports are instructions that agents obey,
 * so an ID that is not plainly an ID never gets in, whatever path it took here.
 */
export function targetModel(route: Route, plan: OrchestrationPlan): string {
  const rule = ruleOf(route, plan)
  const id = rule.modelAliases?.[route.modelId] ?? route.nativeId
  if (!SAFE_MODEL_ID_PATTERN.test(id)) throw new Error('Refusing to export an unsafe model ID.')
  return `${rule.modelPrefix ?? ''}${id}`
}

/**
 * Short Markdown description of how to reach a route. It always names the access: the
 * same model through a subscription and an API has two quotas, prices and data policies.
 */
export function describeTarget(route: Route, plan: OrchestrationPlan): string {
  const rule = ruleOf(route, plan)
  const model = `\`${targetModel(route, plan)}\``
  const access = `via ${accessLabel(route)}`
  if (rule.instance) return `\`${rule.instance}\` / ${model} ${access}`
  if (rule.dispatch === 'external-cli') return `${model} with ${rule.via} ${access}`
  if (rule.dispatch === 'manual') return `${model} with ${accessLabel(route)}, by manual handoff`
  return `${model} ${access}`
}

export function describeEffort(route: Route, effort: Effort, plan: OrchestrationPlan): string {
  if (effortLabel(route, effort) === 'default') return 'default'
  const { instance, effortOption } = ruleOf(route, plan)
  return instance && effortOption ? `\`${effortOption}: ${effort}\`` : `\`${effort}\``
}

/** Every route these files can send work to, the protected ones too. */
export const routesInUse = (plan: OrchestrationPlan): Route[] => [...plannedRoutes(plan), ...clearedRoutes(plan)]

const plannedRoutes = (plan: OrchestrationPlan): Route[] => [
  ...plan.assignments.map((a) => a.primary),
  ...plan.review.flatMap((r) => r.reviewers.slice(0, 1)),
  ...plan.assignments.flatMap((a) => a.fallbacks.map((f) => f.route)),
  ...plan.review.flatMap((r) => r.reviewers),
]

const CLEARED_PER_ACCESS = 6

/**
 * The protected routes to write down. A gateway can clear thirty models, and every session
 * would load them all, so a long access keeps the ones the plan uses, then its best reviewers.
 */
export function clearedRoutes(plan: OrchestrationPlan): Route[] {
  const reviewers = [...new Set(plan.protectedLane.map((r) => r.family))].flatMap((family) => protectedReviewers(plan, family))
  const planned = new Set([...plannedRoutes(plan), ...reviewers].map((r) => r.id))
  const rank = new Map(plan.reviewCandidates.map((r, i) => [r.id, i]))
  const order = (r: Route) => (planned.has(r.id) ? -1 : (rank.get(r.id) ?? Infinity))
  const kept = new Set<string>()
  for (const accessId of new Set(plan.protectedLane.map((r) => r.accessId))) {
    const routes = plan.protectedLane.filter((r) => r.accessId === accessId).sort((a, b) => (order(a) < order(b) ? -1 : order(a) > order(b) ? 1 : 0))
    for (const r of routes.slice(0, Math.max(CLEARED_PER_ACCESS, routes.filter((x) => planned.has(x.id)).length))) kept.add(r.id)
  }
  return plan.protectedLane.filter((r) => kept.has(r.id))
}

/** Claude Code stops reading `AGENTS.md` as soon as a `CLAUDE.md` exists next to it. */
export const keepAgentsRules = (plan: OrchestrationPlan): string =>
  plan.selection.harness === 'claude-code'
    ? ' If the project has an `AGENTS.md` but no `CLAUDE.md`, put `@AGENTS.md` on the first line of the new `CLAUDE.md`, above the block. Otherwise Claude Code stops reading those rules.'
    : ''

// ------------------------------------------------------- native agent files

export interface AgentTarget {
  name: string
  kind: 'author' | 'review'
  role: AuthorRoleId | 'review'
  route: Route
  effort: Effort
  /** When a fallback agent may run. */
  only?: string
}

const slug = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

/** One agent per native route, for harnesses with a documented agent file format. */
export function agentTargets(plan: OrchestrationPlan): AgentTarget[] {
  if (!harnessOf(plan).agentDir) return []
  const isNative = (r: Route) => r.dispatch === 'native'
  const authors = plan.assignments
    .filter((a) => a.role !== 'orchestrator')
    .flatMap((a): AgentTarget[] => [
      { name: `sluice-${a.role}`, kind: 'author', role: a.role, route: a.primary, effort: a.effort },
      ...a.fallbacks.map((f, i): AgentTarget => ({
        name: `sluice-${a.role}-fallback-${i + 1}`, kind: 'author', role: a.role, route: f.route, effort: f.effort,
        only: f.sameQuota
          ? `Only when the model of \`sluice-${a.role}\` is down. It shares the same quota, so never use it while that quota is empty.`
          : 'Only when the previous route is unavailable.',
      })),
    ])
  const reviewers = new Map<string, AgentTarget>()
  const names = new Set<string>()
  // Two IDs can share a slug (`acme/a`, `acme-a`), and a lost file would swap reviewers.
  const uniqueName = (base: string): string => {
    let name = base
    for (let n = 2; names.has(name); n++) name = `${base}-${n}`
    names.add(name)
    return name
  }
  for (const entry of plan.review) {
    for (const route of entry.reviewers) {
      if (reviewers.has(route.id)) continue
      reviewers.set(route.id, {
        name: uniqueName(`sluice-review-${slug(route.accessId)}-${slug(route.nativeId)}`), kind: 'review', role: 'review', route, effort: entry.effort,
      })
    }
  }
  return [...authors, ...reviewers.values()].filter((t) => isNative(t.route))
}

export function agentFile(target: AgentTarget, plan: OrchestrationPlan): string {
  const role = ROLE_BY_ID[target.role]
  const model = targetModel(target.route, plan)
  const shared = sharedSignIns(plan).find((s) => !s.separable && s.accessIds.length > 1 && s.accessIds.includes(target.route.accessId))
  const description = `${role.description} Use for ${role.triggers.join(', ')}. Runs via ${accessLabel(target.route)}.${target.only ? ` ${target.only}` : ''}${shared ? ` Works only while ${shared.tool} is signed in with ${accessLabel(target.route)}. If you are not sure, ask the user.` : ''}`
  const q = JSON.stringify
  const fixed = effortLabel(target.route, target.effort) === 'default'
  const readOnly = target.kind === 'review' || target.role === 'research'
  const frontmatter =
    plan.selection.harness === 'opencode'
      ? [`description: ${q(description)}`, 'mode: subagent', `model: ${q(fixed ? model : `${model}#${target.effort}`)}`]
      : [
          `name: ${target.name}`,
          `description: ${q(description)}`,
          `model: ${q(model)}`,
          ...(fixed ? [] : [`effort: ${target.effort}`]),
          `disallowedTools: ${readOnly ? 'Write, Edit, NotebookEdit, ' : ''}Agent`,
        ]
  const body =
    target.kind === 'review'
      ? [
          'Review the change you are given. You did not write it.',
          '',
          '- One pass. Check correctness first, then security, data loss and concurrency.',
          '- Report real defects only, not style: location, impact and a concrete failure case.',
          '- Do not edit files. Do not delegate.',
          '- If you find nothing, say so and list what you checked.',
        ]
      : [
          role.description,
          '',
          '- Do the work yourself. Do not delegate.',
          '- Stay within the files and limits in the brief.',
          ...(readOnly ? ['- Do not change any file. Cite your sources.'] : []),
          '- Run the validation command from the brief, if any, and report its real result, without long logs.',
          '- If you are blocked, stop and say why.',
        ]
  return ['---', ...frontmatter, '---', '', ...body, ''].join('\n')
}
