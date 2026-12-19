import { ROLE_BY_ID } from '../catalog/index.ts'
import { familyLabel, poolLabel } from '../engine/index.ts'
import type { Assignment, OrchestrationPlan, Route } from '../types.ts'
import { MARKER_END, agentTargets, describeEffort, describeTarget, markerStart, targetModel } from './common.ts'

/**
 * Instructions for the agent, not a report for the user: every line costs context
 * in every session. Rationale, ratings and scores stay out.
 */
export function buildInstructions(plan: OrchestrationPlan): string {
  const { selection } = plan
  const agents = new Map(agentTargets(plan).map((t) => [`${t.role}/${t.route.id}`, t.name]))

  const use = (route: Route, role: string): string => {
    const agent = agents.get(`${role}/${route.id}`)
    return agent ? `agent \`${agent}\` (\`${targetModel(route, plan)}\`)` : describeTarget(route, plan)
  }
  const fallbacks = (a: Assignment): string =>
    a.fallbacks
      .map((f) => {
        const notes = [
          ...(f.effort === a.effort ? [] : [describeEffort(f.route, f.effort, plan)]),
          ...(f.askFirst ? ['ask first'] : []),
          ...(f.degraded ? ['weaker'] : []),
        ]
        return `${use(f.route, a.role)}${notes.length > 0 ? ` (${notes.join(', ')})` : ''}`
      })
      .join(', then ') || 'Stop and ask the user'

  const orchestrator = plan.assignments.find((a) => a.role === 'orchestrator')
  const specialists = plan.assignments.filter((a) => a.role !== 'orchestrator')
  const lines: string[] = [markerStart(plan.catalogDate), '## Orchestration', '']

  if (plan.diagnostics.status === 'draft') {
    lines.push('> **Draft.** This plan has unresolved requirements. Do not rely on it yet:')
    for (const w of plan.diagnostics.warnings.filter((w) => w.severity === 'critical')) lines.push(`> - ${w.message}`)
    lines.push('')
  }

  if (orchestrator) {
    lines.push(
      `You are the orchestrator. Run this session on ${describeTarget(orchestrator.primary, plan)} with effort set to \`${orchestrator.effort}\`.`,
      ...(orchestrator.fallbacks.length > 0 ? [`If it is unavailable: ${fallbacks(orchestrator)}.`] : []),
    )
  } else lines.push('You are the orchestrator.')
  lines.push(
    `Delegated agents do the work themselves and never delegate again. Run at most ${selection.maxConcurrentAgents} at once.`,
    '',
    '### Before acting',
    '',
    `1. ${sensitiveRule(plan, orchestrator?.primary)}`,
    '2. Small edit (about 50 lines or fewer)? Do it yourself.',
    '3. Otherwise, delegate with the first matching row below. If no row matches, handle the task yourself.',
    '',
    '### Routing',
    '',
    '| When the task is… | Use | Effort | If unavailable |',
    '|---|---|---|---|',
    ...ROUTING_ORDER.flatMap((role) => specialists.filter((a) => a.role === role)).map(
      (a) => `| ${sentence(ROLE_BY_ID[a.role].triggers)} | ${use(a.primary, a.role)} | ${describeEffort(a.primary, a.effort, plan)} | ${fallbacks(a)} |`,
    ),
    '',
    '### Review',
    '',
    'Required above about 50 lines, and before publishing anything. Use the family that actually wrote the change, including after a fallback.',
    '',
    '| Author family | Reviewer | Effort | Backup |',
    '|---|---|---|---|',
    ...plan.review.map(({ authorFamily, reviewers, effort, independent, weak }) => {
      const [first, backup] = reviewers
      const note = independent ? (weak ? ' (weaker: add a second pass)' : '') : ' (same family: use a fresh context)'
      return first
        ? `| ${familyLabel(authorFamily)} | ${use(first, 'review')}${note} | ${describeEffort(first, effort, plan)} | ${backup ? use(backup, 'review') : 'Ask the user to review'} |`
        : `| ${familyLabel(authorFamily)} | Ask the user to review | – | – |`
    }),
    '',
    ...(selection.requireIndependentReview ? ['If no reviewer from another family is available, stop and ask the user to review.', ''] : []),
    '### On quota errors',
    '',
    '- After a quota error, skip every model on the same line below for the rest of the session.',
    ...quotaLines(plan),
    paidRule(plan),
    '',
    '### Delegation brief',
    '',
    'Goal · files in scope · limits · validation command · expected output',
    MARKER_END,
    '',
  )
  return lines.join('\n')

  function sensitiveRule(p: OrchestrationPlan, session: Route | undefined): string {
    const intro = 'Secrets, personal data or client data?'
    const targets = [...new Set(p.protectedLane.map((r) => describeTarget(r, p)))]
    if (targets.length === 0) return `${intro} No route is cleared for it. Stop and ask the user.`
    const sessionRule = session && !p.protectedLane.some((r) => r.id === session.id) ? ' This session is not cleared, so do not open the data here.' : ''
    return `${intro} Use only ${targets.join(', ')}, for review too.${sessionRule}`
  }

  function quotaLines(p: OrchestrationPlan): string[] {
    const pools = new Map<string, Set<string>>()
    const inUse = [...p.assignments.flatMap((a) => [a.primary, ...a.fallbacks.map((f) => f.route)]), ...p.review.flatMap((r) => r.reviewers)]
    for (const route of inUse) pools.set(route.pool, (pools.get(route.pool) ?? new Set()).add(`\`${targetModel(route, p)}\``))
    return [...pools].map(([pool, models]) => `- ${poolLabel(pool)}: ${[...models].join(', ')}`)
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

/** Specific rows come before general ones, because the first match wins. */
const ROUTING_ORDER: Assignment['role'][] = ['mechanical', 'architecture', 'complex', 'design', 'writing', 'research', 'coding']

