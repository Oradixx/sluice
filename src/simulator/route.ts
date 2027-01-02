import { ROLE_BY_ID } from '../catalog/index.ts'
import { asksFirst, familyLabel, modelLabel, poolLabel, protectedReviewers, routeLabel, standInFor } from '../engine/index.ts'
import {
  ORCHESTRATOR_NODE,
  delegationEdge,
  fallbackEdge,
  fallbackNode,
  fallbackReviewEdge,
  reviewEdge,
  reviewerNode,
  workNode,
} from '../graph/ids.ts'
import type {
  Assignment,
  AuthorRoleId,
  OrchestrationPlan,
  Route,
  SimulationResult,
  SimulationScenario,
  SimulationStep,
  TaskClassification,
} from '../types.ts'
import { classifyTask, looksCritical } from './classify.ts'

const PAID = ' It is pay-per-use, so the orchestrator asks first.'

export const NO_SCENARIO: SimulationScenario = { primaryUnavailable: false, quotaExhausted: false, sensitiveInput: false, reviewRequested: false }

/**
 * Routing preview. It calls no model and spends no credits. It follows the same
 * rules as the exported instructions, so both tell the same story. Keywords only guess the
 * type of work: `chosen` replaces them.
 */
export function simulate(
  plan: OrchestrationPlan,
  task: string,
  toggles: Partial<SimulationScenario> = {},
  chosen?: AuthorRoleId,
): SimulationResult {
  const scenario = { ...NO_SCENARIO, ...toggles }
  const classification: TaskClassification = chosen
    ? { chosen: true, role: chosen, confidence: 'high', triaged: false, matchedTerms: [] }
    : classifyTask(task)
  const { role } = classification
  const reviewNeeded = scenario.reviewRequested || looksCritical(task)
  const assignment = plan.assignments.find((a) => a.role === role)
  const orchestration = plan.assignments.find((a) => a.role === 'orchestrator')
  const steps: SimulationStep[] = []
  const add = (step: Omit<SimulationStep, 'index' | 'askFirst'> & { askFirst?: boolean }) =>
    steps.push({ index: steps.length + 1, askFirst: false, ...step })
  const result = (r: Partial<SimulationResult> & Pick<SimulationResult, 'status'>): SimulationResult => ({
    task, scenario, classification, steps, orchestrator: null, author: null, reviewNeeded, reviewer: null,
    usedFallback: false, independentReview: false, ...r,
  })

  const protectedIds = new Set(plan.protectedLane.map((r) => r.id))
  const downRoute = scenario.primaryUnavailable ? assignment?.primary.id : undefined
  const emptyPool = scenario.quotaExhausted ? assignment?.primary.pool : undefined
  /** One rule for every step: an outage or an empty quota also hits the orchestrator and the reviewer. */
  const usable = (r: Route) =>
    r.id !== downRoute && r.pool !== emptyPool && (!scenario.sensitiveInput || protectedIds.has(r.id))

  /** A route that replaces the usual one needs approval when it is pay-per-use. */
  const needsApproval = (route: Route, usual: Route | undefined) => route.id !== usual?.id && asksFirst(route, plan.selection)

  const pick = (a: Assignment | undefined): Route | undefined => {
    if (!a) return undefined
    // usable() removes only the failed route on an outage, or its entire pool on exhaustion.
    return usable(a.primary) ? a.primary : standInFor(a, plan.selection, usable, scenario.sensitiveInput)
  }

  // 1. The orchestrator classifies the request.
  const orchestrator = pick(orchestration)
  if (!orchestrator) {
    add({
      kind: 'blocked', role: 'orchestrator', route: null, nodeId: ORCHESTRATOR_NODE, edgeId: null,
      title: 'No orchestrator is available',
      detail: scenario.sensitiveInput && orchestration
        ? 'No route cleared for sensitive data can run the main session. Stop and ask the user.'
        : emptyPool && orchestration?.primary.pool === emptyPool
          ? `${whySkipped(orchestration.primary, scenario, protectedIds)} No other route can run the main session. Stop and ask the user.`
        : 'No route can run the main session under these conditions. Stop and ask the user.',
    })
    return result({ status: 'blocked' })
  }
  const orchestratorAsks = needsApproval(orchestrator, orchestration!.primary)
  const takeover = orchestrator.id === orchestration!.primary.id
    ? ''
    : ` ${routeLabel(orchestrator)} takes over as orchestrator.${orchestratorAsks ? ' It is pay-per-use, so the user must approve it first.' : ''}`
  const terms = classification.matchedTerms.slice(0, 3).map((m) => `"${m.term}"`).join(', ')
  add({
    kind: 'classify', role: 'orchestrator', route: orchestrator, nodeId: ORCHESTRATOR_NODE, edgeId: null, askFirst: orchestratorAsks,
    title: classification.triaged
      ? 'Orchestrator triages the request'
      : role === 'orchestrator' ? 'Orchestrator keeps the task' : `Classified as ${ROLE_BY_ID[role].label}`,
    detail: (classification.chosen
      ? 'You chose this type of work.'
      : classification.triaged
        ? 'No keyword points to a specialist, so this preview keeps the task here. Choose the type of work to test a specialist.'
        : `Matched ${terms} with ${classification.confidence} confidence.`) + takeover,
  })

  // 2. A specialist takes the task, or a fallback replaces it.
  const author = pick(assignment)
  if (!assignment || !author) {
    add({
      kind: 'blocked', role, route: null, nodeId: workNode(role), edgeId: assignment ? delegationEdge(role) : null,
      title: `${ROLE_BY_ID[role].label} has no available route`,
      detail: !assignment
        ? 'This role has no model in your plan.'
        : `${whySkipped(assignment.primary, scenario, protectedIds)} No permitted route remains, so the orchestrator stops and asks the user.`,
    })
    return result({ status: 'blocked', orchestrator })
  }
  const usedFallback = author.id !== assignment.primary.id
  const authorNode = usedFallback ? fallbackNode(role) : workNode(role)
  if (usedFallback) {
    const askFirst = needsApproval(author, assignment.primary)
    const ask = askFirst ? PAID : ''
    add({
      // Stays on the specialist that failed, so the path never jumps to the fallback.
      kind: 'reroute', role, route: author, nodeId: workNode(role), edgeId: delegationEdge(role), askFirst,
      title: scenario.sensitiveInput && !protectedIds.has(assignment.primary.id) ? 'A protected route takes over' : 'Fallback activates',
      detail: `${whySkipped(assignment.primary, scenario, protectedIds)} ${routeLabel(author)} takes over.${ask}`,
    })
  }
  add({
    kind: 'execute', role, route: author, nodeId: authorNode, edgeId: usedFallback ? fallbackEdge(role) : delegationEdge(role),
    title: `${modelLabel(author)} does the work`,
    detail: role === 'orchestrator' ? 'The orchestrator works directly, without delegating.' : `${ROLE_BY_ID[role].label} runs via ${routeLabel(author).split(' via ')[1]}.`,
  })

  // 3. Another family reviews whoever actually wrote the work, if it is critical or the user asks.
  if (!reviewNeeded) {
    add({
      kind: 'return', role: 'orchestrator', route: orchestrator, nodeId: ORCHESTRATOR_NODE, edgeId: null,
      title: 'Orchestrator checks the result',
      detail: 'Nothing here looks critical and nobody asked for a review, so a passing test is enough. It runs the validation again, then reports to the user.',
    })
    return result({ status: 'completed', orchestrator, author, usedFallback })
  }
  const listedFor = (f: Route['family']) => plan.review.find((r) => r.authorFamily === f)?.reviewers ?? []
  const reviewers = (scenario.sensitiveInput ? protectedReviewers(plan, author.family) : listedFor(author.family)).filter(usable)
  const independent = reviewers.find((r) => r.family !== author.family)
  // Like the exported rule: when every listed reviewer is out, the author model reviews in a fresh
  // context. A model can be good enough for light work and still have a context too short for that.
  const reviewer = independent ?? reviewers[0] ?? plan.reviewCandidates.find((r) => r.id === author.id)
  if (!reviewer) {
    add({
      kind: 'return', role: 'orchestrator', route: orchestrator, nodeId: ORCHESTRATOR_NODE, edgeId: null,
      title: 'You review the result',
      detail: `No listed reviewer is available, and the context of ${modelLabel(author)} is too short for a review. The orchestrator runs the validation again, then asks you to review the work.`,
    })
    return result({ status: 'completed', orchestrator, author, usedFallback })
  }
  const family = familyLabel(author.family)
  // Usual for the work as planned, and for whoever wrote it: the export marks its backups the same way.
  const reviewerAsks = [assignment.primary, author].some((r) => needsApproval(reviewer, listedFor(r.family)[0]))
  add({
    kind: 'review', role: 'review', route: reviewer, nodeId: reviewerNode(role),
    edgeId: usedFallback ? fallbackReviewEdge(role) : reviewEdge(role), askFirst: reviewerAsks,
    title: `${modelLabel(reviewer)} reviews the result`,
    detail: `${
      independent
        ? `${family} wrote it, so ${familyLabel(reviewer.family)} reviews it.`
        : `No other family is available, so ${reviewer.modelId === author.modelId ? 'the same model' : `another ${family} model`} reviews it in a fresh context. Check the result yourself too.`
    }${reviewerAsks ? PAID : ''}`,
  })

  // 4. The result goes back to the orchestrator.
  add({
    kind: 'return', role: 'orchestrator', route: orchestrator, nodeId: ORCHESTRATOR_NODE, edgeId: null,
    title: 'Orchestrator receives the result',
    detail: 'It handles the review remarks, runs the validation again, then reports to the user.',
  })
  return result({ status: 'completed', orchestrator, author, reviewer, usedFallback, independentReview: Boolean(independent) })
}

function whySkipped(primary: Route, scenario: SimulationScenario, protectedIds: Set<string>): string {
  if (scenario.sensitiveInput && !protectedIds.has(primary.id)) return `${routeLabel(primary)} is not cleared for sensitive data.`
  if (scenario.quotaExhausted) return `${poolLabel(primary.pool)} is out of quota, so every route on it is skipped until the reset, and the user is told.`
  return `${routeLabel(primary)} is unavailable.`
}
