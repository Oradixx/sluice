import { ACCESS_BY_ID, CRITICAL_WORK, PROVIDERS, ROLE_BY_ID, ROUTING_ORDER } from '../catalog/index.ts'
import { accessLabel, asksFirst, effortLabel, effortOn, familyLabel, poolMarkdown, protectedReviewers, sharedSignIns } from '../engine/index.ts'
import type { Assignment, Effort, OrchestrationPlan, Route } from '../types.ts'
import { MARKER_END, agentTargets, describeEffort, describeTarget, harnessOf, markerStart, routesInUse, ruleOf, targetModel } from './common.ts'

const SAME_FAMILY = 'same family: use a fresh context, then ask the user to check'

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
  const noEffort = plan.assignments.some((a) => [a.primary, ...a.fallbacks.map((f) => f.route)].some((r) => effortLabel(r, a.effort) === 'default')) ||
    plan.review.some((r) => r.reviewers.some((route) => effortLabel(route, r.effort) === 'default'))
  const at = (route: Route, effort: Effort) => (effortLabel(route, effort) === 'default' ? 'its default effort' : `\`${effort}\` effort`)
  const fallbacks = (a: Assignment): string =>
    a.fallbacks
      .map((f) => {
        const notes = [
          ...(effortLabel(f.route, f.effort) === effortLabel(a.primary, a.effort) ? [] : [describeEffort(f.route, f.effort, plan)]),
          ...(f.askFirst ? ['ask first'] : []),
          ...(f.degraded ? ['weaker'] : []),
          ...(f.sameQuota ? ['same quota: only if the model itself is down'] : []),
        ]
        return `${nameTarget(f.route, a.role)}${notes.length > 0 ? ` (${notes.join(', ')})` : ''}`
      })
      .join(', then ') || 'Stop and ask the user'

  /** A reviewer that replaces the usual one. */
  const backupReviewer = (route: Route, ...more: string[]): string => {
    const notes = [...more, ...(asksFirst(route, selection) ? ['ask first'] : [])]
    return `${nameTarget(route, 'review')}${notes.length > 0 ? ` (${notes.join(', ')})` : ''}`
  }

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
      `\`${targetModel(orchestrator.primary, plan)}\` at ${at(orchestrator.primary, orchestrator.effort)}`,
      ...orchestrator.fallbacks.map((f) => `\`${targetModel(f.route, plan)}\` at ${at(f.route, f.effort).replace('` effort', '`')}`),
    ]
    lines.push(
      `You are the orchestrator. In the ${harnessOf(plan).label} model picker, select the closest match to ${[first, ...others].join(', or else ')}.`,
    )
  } else if (orchestrator) {
    lines.push(
      `You are the orchestrator. Run this session on ${describeTarget(orchestrator.primary, plan)} ${
        effortLabel(orchestrator.primary, orchestrator.effort) === 'default' ? 'at its default effort' : `with effort set to \`${orchestrator.effort}\``
      }.`,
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
    `The user requests this delegation, with these models, efforts and fallbacks. Always pass the effort${effortOptions.length > 1 ? ` (${effortOptions.join(', ')})` : ''}${noEffort ? ', except where it says default' : ''}. Never use another model unasked: if none is left, stop and ask.`,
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
      const note = independent ? (weak ? ' (weaker)' : '') : ` (${SAME_FAMILY})`
      const backupNotes = [
        ...(independent ? [] : [SAME_FAMILY]),
        ...(first && backup && effortLabel(backup, effort) !== effortLabel(first, effort) ? [describeEffort(backup, effort, plan)] : []),
      ]
      return first
        ? `| ${familyLabel(authorFamily)} | ${nameTarget(first, 'review')}${note} | ${describeEffort(first, effort, plan)} | ${backup ? backupReviewer(backup, ...backupNotes) : '–'} |`
        : `| ${familyLabel(authorFamily)} | Ask the user to review | – | – |`
    }),
    '',
    ...sensitiveReview(plan),
    `If no listed reviewer is available, have the author model review in a fresh context, then ask the user to check${shortAuthors(plan)}.`,
    '',
    ...commands(plan),
    '### On quota errors',
    '',
    '- Skip every model on the same line below, through that access, until the announced reset, or for the session. Tell the user.',
    ...quotaLines(plan),
    ...gatewayLines(plan),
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

  /** A model can be good enough for light work and still have a context too short for a review. Same sentence, so same condition. */
  function shortAuthors(p: OrchestrationPlan): string {
    const canReview = new Set(p.reviewCandidates.map((r) => r.id))
    const names = [...new Set(routesInUse(p).filter((r) => !canReview.has(r.id)).map((r) => describeTarget(r, p)))]
    if (names.length === 0) return ''
    return `; for work by ${names.join(' or ')}, whose context is too short for that, ask the user to review instead`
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
    const byReviewers = new Map<string, string[]>()
    for (const { family, listed, cleared } of rows) {
      const reviewers = cleared.map(
        (r) => `${r.id === listed[0]?.id ? nameTarget(r, 'review') : backupReviewer(r)} at ${describeEffort(r, effortOn(p, r, 'review'), p)}${r.family === family ? ` (${SAME_FAMILY})` : ''}`,
      )
      const text = reviewers.join(', then ') || 'ask the user to review'
      byReviewers.set(text, [...(byReviewers.get(text) ?? []), familyLabel(family)])
    }
    return [
      'For sensitive data, use these reviewers instead of the table:',
      '',
      ...[...byReviewers].map(([reviewers, authors]) => `- ${authors.join(', ')} work: ${reviewers}`),
      '',
    ]
  }

  /** One line per command-line agent, so that no session has to guess its flags. */
  function commands(p: OrchestrationPlan): string[] {
    const rules = new Map(routesInUse(p).map((r) => ruleOf(r, p)).filter((rule) => rule.command).map((rule) => [rule.via, rule]))
    if (rules.size === 0) return []
    return [
      '### Commands',
      '',
      `Run these from a shell${noEffort ? ', without the effort where it says default' : ''}. \`<brief>\` is a temporary file: inline, its \`$(…)\` and backticks would run. For work that edits files, add the flag in brackets.`,
      '',
      ...[...rules].map(([via, { command, unattended }]) => `- ${via}: \`${command}\`${unattended ? ` [\`${unattended}\`]` : ''}`),
      '',
    ]
  }

  /** Two quotas at one reseller still fail together when it goes down. */
  function gatewayLines(p: OrchestrationPlan): string[] {
    const pools = new Map<string, Set<string>>()
    for (const route of routesInUse(p)) {
      const { gateway } = route
      if (gateway) pools.set(gateway, (pools.get(gateway) ?? new Set()).add(poolMarkdown(route.pool)))
    }
    return [...pools].filter(([, quotas]) => quotas.size > 1).map(
      ([gateway, quotas]) => `- ${[...quotas].join(' and ')} depend on ${PROVIDERS.find((x) => x.id === gateway)!.label}. If it is down, skip them all.`,
    )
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
      const never = excluded.map((id) => ` Never use it with ${label(id)}, which bills per use.`).join('')
      if (separable) {
        return `- ${[...names, ...excluded.map(label)].join(' and ')} need separate ${tool} instances. Use the one signed in with the access named above.${never} If you cannot tell them apart, ask the user.`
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
    return '- Ask the user before any switch to a pay-per-use route.'
  }

  function sentence(triggers: string[]): string {
    const text = triggers.join('; ')
    return text.charAt(0).toUpperCase() + text.slice(1)
  }
}
