import { ACCESS_BY_ID, CRITICAL_WORK, ROLE_BY_ID, ROUTING_ORDER } from '../catalog/index.ts'
import { accessLabel, asksFirst, familyLabel, poolMarkdown, protectedReviewers, sharedSignIns } from '../engine/index.ts'
import type { Assignment, OrchestrationPlan, Route } from '../types.ts'
import { MARKER_END, agentTargets, describeEffort, describeTarget, harnessOf, markerStart, routesInUse, ruleOf, targetModel } from './common.ts'

/**
 * Instructions for the agent, not a report for the user: every line costs context
 * in every session. Rationale, ratings and scores stay out.
 */
export function buildInstructions(plan: OrchestrationPlan): string {
  const { selection } = plan
  const agents = new Map(agentTargets(plan).map((t) => [`${t.role}/${t.route.id}`, t.name]))

  const nameTarget = (route: Route, role: string): string => {
    const agent = agents.get(`${role}/${route.id}`)
    return agent ? `agent \`${agent}\` (\`${targetModel(route, plan)}\` via ${accessLabel(route)})` : describeTarget(route, plan)
  }
  /** Each instance names its effort option in its own way. Said once, it also covers backups at the usual level. */
  const effortOptions = [...new Set(routesInUse(plan).flatMap((r) => {
    const { instance, effortOption } = ruleOf(r, plan)
    return instance && effortOption ? [`\`${effortOption}\` for \`${instance}\``] : []
  }))]
  const fallbacks = (a: Assignment): string =>
    a.fallbacks
      .map((f) => {
        const notes = [
          ...(f.effort === a.effort ? [] : [describeEffort(f.route, f.effort, plan)]),
          ...(f.askFirst ? ['ask first'] : []),
          ...(f.degraded ? ['weaker'] : []),
          ...(f.sameQuota ? ['same quota: only if the model itself is down'] : []),
        ]
        return `${nameTarget(f.route, a.role)}${notes.length > 0 ? ` (${notes.join(', ')})` : ''}`
      })
      .join(', then ') || 'Stop and ask the user'

  /** A reviewer that replaces the usual one. */
  const backupReviewer = (route: Route): string => `${nameTarget(route, 'review')}${asksFirst(route, selection) ? ' (ask first)' : ''}`

  const orchestrator = plan.assignments.find((a) => a.role === 'orchestrator')
  const specialists = plan.assignments.filter((a) => a.role !== 'orchestrator')
  const lines: string[] = [markerStart(plan.catalogDate), '## Orchestration', '']

  if (plan.diagnostics.status === 'draft') {
    lines.push('> **Draft.** This plan has unresolved requirements. Do not rely on it yet:')
    for (const w of plan.diagnostics.warnings.filter((w) => w.severity === 'critical')) lines.push(`> - ${w.message} ${w.remedy ?? ''}`.trimEnd())
    lines.push('')
  }

  if (orchestrator && harnessOf(plan).cloudSession) {
    // The main session runs a model from the harness's own picker, never one of these routes.
    const [first, ...others] = [
      `\`${targetModel(orchestrator.primary, plan)}\` at \`${orchestrator.effort}\` effort`,
      ...orchestrator.fallbacks.map((f) => `\`${targetModel(f.route, plan)}\`${f.effort === orchestrator.effort ? '' : ` at \`${f.effort}\``}`),
    ]
    lines.push(
      `You are the orchestrator. In the ${harnessOf(plan).label} model picker, select the closest match to ${[first, ...others].join(', or else ')}.`,
      ...(selection.privacy === 'no-training' ? ['Keep Privacy Mode on. If it is off, stop and tell the user.'] : []),
    )
  } else if (orchestrator) {
    lines.push(
      `You are the orchestrator. Run this session on ${describeTarget(orchestrator.primary, plan)} with effort set to \`${orchestrator.effort}\`.`,
      ...(orchestrator.fallbacks.length > 0 ? [`If it is unavailable: ${fallbacks(orchestrator)}.`] : []),
    )
  } else lines.push('You are the orchestrator.')
  lines.push(
    `Delegated agents never delegate again. Run at most ${selection.maxConcurrentAgents} at once.`,
    '',
    '### Before acting',
    '',
    `1. ${sensitiveRule(plan, orchestrator?.primary)}`,
    '2. Question, idea, or simple, obvious edit to one or two files? Do it yourself.',
    '3. Otherwise, delegate with the first matching row. If none matches, do it yourself.',
    '',
    '### Routing',
    '',
    `The user requests this delegation, with these models, efforts and fallbacks. Always pass the effort${effortOptions.length > 1 ? ` (${effortOptions.join(', ')})` : ''}. Never use another model unasked: if none is left, stop and ask.`,
    '',
    '| When the task is… | Use | Effort | If unavailable |',
    '|---|---|---|---|',
    ...ROUTING_ORDER.flatMap((role) => specialists.filter((a) => a.role === role)).map(
      (a) => `| ${sentence(ROLE_BY_ID[a.role].triggers)} | ${nameTarget(a.primary, a.role)} | ${describeEffort(a.primary, a.effort, plan)} | ${fallbacks(a)} |`,
    ),
    '',
    '### Review',
    '',
    `Only for critical work (${CRITICAL_WORK.join(', ')}) or on request: one pass, real defects only. Otherwise, a passing test is enough. Use the family that actually wrote the change.`,
    '',
    '| Author family | Reviewer | Effort | Backup |',
    '|---|---|---|---|',
    ...plan.review.map(({ authorFamily, reviewers, effort, independent, weak }) => {
      const [first, backup] = reviewers
      const note = independent ? (weak ? ' (weaker)' : '') : ' (same family: use a fresh context)'
      return first
        ? `| ${familyLabel(authorFamily)} | ${nameTarget(first, 'review')}${note} | ${describeEffort(first, effort, plan)} | ${backup ? backupReviewer(backup) : 'Ask the user to review'} |`
        : `| ${familyLabel(authorFamily)} | Ask the user to review | – | – |`
    }),
    '',
    selection.requireIndependentReview
      ? 'If no listed reviewer from another family is available, stop and ask the user to review.'
      : 'If no listed reviewer is available, stop and ask the user to review.',
    '',
    ...sensitiveReview(plan),
    '### On quota errors',
    '',
    '- Skip every model on the same line below, through that access, until the announced reset, or for the session. Tell the user.',
    ...quotaLines(plan),
    ...signInLines(plan),
    ...paidWork(plan),
    paidRule(plan),
    '',
    '### Delegation brief',
    '',
    'Goal · files in scope · limits · validation command · real result, no long logs. For research or review, add "change nothing". Then rerun the validation yourself.',
    MARKER_END,
    '',
  )
  return lines.join('\n')

  function sensitiveRule(p: OrchestrationPlan, session: Route | undefined): string {
    const intro = 'Secrets, personal data or client data?'
    const targets = [...new Set(p.protectedLane.map((r) => describeTarget(r, p)))]
    if (targets.length === 0) return `${intro} No route is cleared for it. Stop and ask the user.`
    const sessionRule = session && !p.protectedLane.some((r) => r.id === session.id) ? ' This session is not cleared, so do not open the data here.' : ''
    return `${intro} Use only ${targets.join(', ')}, for review too. Any other access is not cleared, even for the same model.${sessionRule}`
  }

  /** Only when the review table would send cleared work to a reviewer that is not cleared. */
  function sensitiveReview(p: OrchestrationPlan): string[] {
    const families = [...new Set(p.protectedLane.map((r) => r.family))].sort()
    const rows = families.map((family) => ({
      family,
      listed: p.review.find((r) => r.authorFamily === family)?.reviewers ?? [],
      cleared: protectedReviewers(p, family),
    }))
    if (rows.every(({ listed, cleared }) => listed.map((r) => r.id).join() === cleared.map((r) => r.id).join())) return []
    return [
      'For sensitive data, use these reviewers instead of the table, at the same effort:',
      '',
      ...rows.map(({ family, listed, cleared }) => {
        const reviewers = cleared.map(
          (r) => `${r.id === listed[0]?.id ? nameTarget(r, 'review') : backupReviewer(r)}${r.family === family ? ' (same family: use a fresh context)' : ''}`,
        )
        return `- ${familyLabel(family)} work: ${[...reviewers, 'ask the user to review'].join(', then ')}`
      }),
      '',
    ]
  }

  function quotaLines(p: OrchestrationPlan): string[] {
    const pools = new Map<string, Set<string>>()
    for (const route of routesInUse(p)) pools.set(route.pool, (pools.get(route.pool) ?? new Set()).add(`\`${targetModel(route, p)}\``))
    return [...pools].map(([pool, models]) => `- ${poolMarkdown(pool)}: ${[...models].join(', ')}`)
  }

  /** Without this, a move to another access, or back, would silently stay on the same account. */
  function signInLines(p: OrchestrationPlan): string[] {
    const label = (id: string) => ACCESS_BY_ID.get(id)!.label
    return sharedSignIns(p).map(({ tool, accessIds, excluded, separable }) => {
      const names = accessIds.map(label)
      const never = excluded.map((x) => ` Never use it with ${label(x.accessId)}, which ${x.why === 'training' ? 'may train on the data' : 'bills per use'}.`).join('')
      if (separable) {
        return `- ${[...names, ...excluded.map((x) => label(x.accessId))].join(' and ')} need separate ${tool} instances. Use the one signed in with the access named above.${never} If you cannot tell them apart, ask the user.`
      }
      const change = names.length > 1 ? ` Before you move between ${names.join(' and ')}, in either direction, stop and ask the user to switch it.` : ''
      return `- ${tool} holds one sign-in at a time. Start with ${names[0]}.${change}${never}`
    })
  }

  function paidWork(p: OrchestrationPlan): string[] {
    const planned = p.diagnostics.warnings.find((w) => w.code === 'PAID_PRIMARY')
    return planned ? [`- Pay-per-use from the start: ${planned.roles.map((r) => ROLE_BY_ID[r].label).join(', ')}. Tell the user before the first use.`] : []
  }

  function paidRule(p: OrchestrationPlan): string {
    if (p.selection.budget === 'free-only') return '- Never use a pay-per-use route.'
    return p.selection.budget === 'performance' && p.selection.allowPaidFallback
      ? '- Pay-per-use fallbacks are allowed.'
      : '- Ask the user before any switch to a pay-per-use route.'
  }

  function sentence(triggers: string[]): string {
    const text = triggers.join('; ')
    return text.charAt(0).toUpperCase() + text.slice(1)
  }
}
