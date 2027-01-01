import { ACCESS_BY_ID, HARNESS_BY_ID, MODEL_BY_ID, POOL_LABELS } from '../catalog/index.ts'
import type { Alternative, Dim, Dispatch, Effort, ExclusionReason, OrchestrationPlan, Reason, Route, TradeOff } from '../types.ts'

/**
 * The only place that turns engine facts into prose. Copy must restate what the
 * optimizer weighed. It never weighs reviewer availability, so never claim that a
 * route was chosen for the review options it leaves.
 */

const DIM_LABEL: Record<Dim, string> = {
  reasoning: 'reasoning',
  coding: 'coding',
  agentic: 'agentic work',
  design: 'design',
  writing: 'writing',
  research: 'research',
  speed: 'speed',
}

export const DISPATCH_LABEL: Record<Dispatch, string> = {
  native: 'Native',
  'external-cli': 'External CLI',
  manual: 'Manual',
}

export const modelLabel = (route: Route): string => MODEL_BY_ID.get(route.modelId)?.label ?? route.nativeId
export const accessLabel = (route: Route): string => ACCESS_BY_ID.get(route.accessId)?.label ?? 'Custom model'
export const routeLabel = (route: Route): string => `${modelLabel(route)} via ${accessLabel(route)}`

/** Local and custom models may not declare effort levels, so theirs stays at the default. */
export function effortLabel(route: Route, effort: Effort): Effort | 'default' {
  const access = ACCESS_BY_ID.get(route.accessId)
  return !access || access.models.find((m) => m.modelId === route.modelId)?.fixedEffort ? 'default' : effort
}

export const poolLabel = (pool: string): string => POOL_LABELS.get(pool) ?? pool.replace(/^custom:/, '')

/**
 * Markdown code span. The fence is longer than any run of backticks inside, so the
 * text cannot close it, and a URL-like ID never becomes a link.
 */
export function codeSpan(text: string): string {
  const longest = Math.max(0, ...[...text.matchAll(/`+/g)].map((m) => m[0].length))
  const fence = '`'.repeat(longest + 1)
  return longest > 0 ? `${fence} ${text} ${fence}` : `${fence}${text}${fence}`
}

/** `poolLabel` for Markdown files. Only catalog labels are trusted as prose. */
export const poolMarkdown = (pool: string): string =>
  POOL_LABELS.has(pool) ? poolLabel(pool) : codeSpan(poolLabel(pool))

/** Finds any route the plan mentions, alternatives and exclusions included. */
export function findRoute(plan: OrchestrationPlan, routeId: string): Route | undefined {
  const routes = [
    ...plan.assignments.flatMap((a) => [a.primary, ...a.alternatives.map((x) => x.route), ...a.excluded.map((x) => x.route)]),
    ...plan.uncovered.flatMap((u) => u.excluded.map((x) => x.route)),
  ]
  return routes.find((r) => r.id === routeId)
}

export function explainReason(reason: Reason, plan: OrchestrationPlan): string {
  const name = (routeId: string) => {
    const route = findRoute(plan, routeId)
    return route ? routeLabel(route) : 'another route'
  }
  const model = (routeId: string) => {
    const route = findRoute(plan, routeId)
    return route ? modelLabel(route) : 'a stronger model'
  }
  switch (reason.kind) {
    case 'pinned':
      return 'You pinned this route.'
    case 'only-eligible':
      return "The only route in your stack that meets this role's requirements."
    case 'best-fit':
      return `The strongest fit in your stack for this role, rated ${reason.rating}/5 for ${DIM_LABEL[reason.dimension]}.`
    case 'near-best-fit':
      return `Meets this role's quality bar, rated ${reason.rating}/5 for ${DIM_LABEL[reason.dimension]}. The strongest fit is ${name(reason.bestRouteId)}.`
    case 'spares-quota':
      return `Saves ${poolLabel(reason.pool)} quota for other roles instead of using ${name(reason.insteadOfRouteId)}.`
    case 'no-marginal-cost':
      return {
        subscription: 'Included in your subscription, so it adds no usage cost.',
        free: 'Uses a free tier, so it adds no usage cost.',
        local: 'Runs on your own hardware, so it adds no usage cost.',
      }[reason.access]
    case 'good-enough':
      return `Good enough for this role. A task with ${model(reason.insteadOfRouteId)} costs about ${reason.timesCheaper}× as much at API prices.`
    case 'avoids-cost':
      return `Avoids the pay-per-use cost of ${name(reason.insteadOfRouteId)}.`
  }
}

const tokens = (n: number) => `${Math.round(n / 1000)}K`

export function explainExclusion(reason: ExclusionReason): string {
  switch (reason.kind) {
    case 'budget':
      return 'Pay-per-use, and your budget is free only.'
    case 'context':
      return `Its ${tokens(reason.have)} context is below the ${tokens(reason.need)} this role needs.`
    case 'harness':
      return `${HARNESS_BY_ID[reason.harness].label} cannot run this route as its main session.`
    case 'quality-floor':
      return 'Too far below the strongest fit for this role.'
  }
}

const TRADE_OFF: Record<TradeOff, string> = {
  'stronger-fit': 'Stronger fit for this role',
  'weaker-fit': 'Weaker fit for this role',
  faster: 'Faster',
  slower: 'Slower',
  'paid-per-use': 'Pay-per-use',
  'no-marginal-cost': 'No usage cost',
  'larger-context': 'Larger context',
  'other-quota-pool': 'Uses a different quota',
  'manual-dispatch': 'Needs a manual handoff',
}

export const explainTradeOff = (tradeOff: TradeOff): string => TRADE_OFF[tradeOff]

const EFFECT: Record<Alternative['effect'], string> = {
  better: 'Improves the overall plan',
  same: 'Equivalent for the overall plan',
  worse: 'Weakens the overall plan',
  'not-compared': 'Meets the quality bar, but was not compared in detail',
}

export const explainEffect = (effect: Alternative['effect']): string => EFFECT[effect]
