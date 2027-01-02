/**
 * Sluice domain model. Pure data: no React, no I/O.
 *
 * Key decision: the engine assigns *routes* (model × access), never bare models.
 * Claude through a subscription, an API or Copilot is one model with three
 * quotas, costs and privacy policies.
 */

import type { Family } from './catalog/families.ts'
export type { Family }

// ---------------------------------------------------------------- primitives

/** Coarse on purpose: no fake precision. */
export type Rating = 1 | 2 | 3 | 4 | 5
export type Effort = 'low' | 'medium' | 'high' | 'max'
export type Dim = 'reasoning' | 'coding' | 'agentic' | 'design' | 'writing' | 'research' | 'speed'
export type AuthorRoleId =
  | 'orchestrator'
  | 'research'
  | 'coding'
  | 'complex'
  | 'design'
  | 'architecture'
  | 'writing'
  | 'mechanical'
export type RoleId = AuthorRoleId | 'review'
export type GoalId = 'all-round' | 'coding' | 'design' | 'research' | 'writing' | 'budget'
export type BudgetMode = 'free-only' | 'balanced' | 'performance'
/** How the harness can reach a route. */
export type Dispatch = 'native' | 'external-cli' | 'manual'
export type HarnessId = 'generic' | 't3-code' | 'claude-code' | 'opencode' | 'cursor' | 'antigravity'
/** Command-line agents that come with an offer. */
export type ToolId = 'claude' | 'codex' | 'antigravity' | 'copilot' | 'vibe' | 'grok' | 'kiro' | 'commandcode' | 'droid' | 'amp'
export type AccessKind = 'subscription' | 'api' | 'free' | 'local'
export type TrainingPolicy = 'no' | 'opt-out' | 'yes' | 'unknown'
export type Confidence = 'high' | 'medium' | 'low'
export type LocalContextTokens = 32768 | 65536 | 131072 | 262144

// ------------------------------------------------------------------- catalog

export type CapabilityScores = Record<Dim, Rating>

export interface EvidenceRecord {
  confidence: Confidence
  /** ISO date of the last verification. */
  asOf: string
  sources: string[]
  note?: string
}

/** Facts (price, context) and ratings (judgment) carry separate confidence. */
export interface ModelEvidence {
  facts: EvidenceRecord
  ratings: EvidenceRecord
}

export interface ModelPricing {
  /** USD per 1M input tokens. */
  input: number
  /** USD per 1M output tokens. */
  output: number
  /** Rates above a long-context threshold, when the provider has one. */
  longContext?: { aboveTokens: number; input: number; output: number }
  note?: string
}

export interface ModelSpec {
  id: string
  label: string
  family: Family
  /** null = the user decides at load time (`UserSelection.localContextTokens`). */
  contextTokens: number | null
  efforts: [Effort, ...Effort[]]
  capabilities: CapabilityScores
  /** null = runs on the user's own hardware. */
  pricing: ModelPricing | null
  /** Measured USD per benchmark task at API prices. Missing efforts are estimated. */
  taskCost?: Partial<Record<Effort, number>>
  /** Efforts of `taskCost` derived from another board or interpolated. They rank models and are never quoted. */
  estimatedCost?: Effort[]
  /** Approximate download size for local models. */
  sizeGb?: number
  supersededBy?: string
  deprecated?: { retiresOn: string; note: string }
  evidence: ModelEvidence
}

export interface AccessModelEntry {
  modelId: string
  /** Identifier this access expects, when it differs from the catalog ID. */
  nativeId: string
  /** Estimated quota units consumed per unit of role volume. Includes `quotaRate`. */
  drain: number
  /**
   * How fast this model uses up this plan, compared with what its API price suggests.
   * Set when the provider publishes it: 0.25 means that the plan includes four times more of it.
   */
  quotaRate?: number
  /** No effort can be set for the model here, as with local ones. Exports say "default" and pass none. */
  fixedEffort?: true
  /** Utility points (0–2,000) charged to pay-per-use routes before the budget factor. */
  costPenalty: number
  /** A data policy of its own that the user should know about. It never excludes the route. */
  trainingNote?: string
  /** What the account must allow before this model answers, when it is off by default. */
  condition?: string
}

/** Limits that an access applies to some of its models only. The capacity stays that of the plan. */
export interface SeparateQuota {
  pool: string
  /** Names the quota in prose, e.g. "Google AI Pro (Claude models)". */
  label: string
  /**
   * How much faster these models use up the plan's capacity than their price suggests.
   * Above 1 for a small quota. Already included in `AccessModelEntry.drain`.
   */
  drainFactor: number
  modelIds: string[]
}

/**
 * Every way to run an offer from another tool. The rule of each harness derives from it.
 * An offer with neither can only be used by hand, in its own app.
 */
export interface Reach {
  /** The agent this offer signs in to. */
  tool?: ToolId
  opencode?: {
    /** Provider ID in OpenCode, the part before the slash. */
    provider: string
    /** Names that differ from the native ID of the access, by catalog model ID. */
    aliases?: Record<string, string>
    /** What to connect, when any key of the provider will not do. Every harness that goes through OpenCode says it. */
    connect?: string
    /** Mechanism label, when it is not OpenCode alone. */
    via?: string
  }
}

export interface AccessSpec {
  id: string
  providerId: string
  label: string
  /** The plan and its size, such as "Google AI" and "Ultra 20x". Sizes of one plan share a row. */
  plan: string
  tier: string
  /** Shown in the pickers before any search. */
  common?: true
  /** The provider that resells models from several labs through its own servers, which can all fail at once. */
  gateway?: string
  kind: AccessKind
  reach: Reach
  /** Human-readable price, e.g. "$20/month". */
  price: string
  /** Estimated quota units; null = not limited by a quota. */
  capacity: number | null
  /** Accesses sharing a pool run out together. */
  pool: string
  /** Names the main pool when it does not cover every model of the access. */
  poolLabel?: string
  /** Models listed here leave the main pool. */
  separateQuotas?: SeparateQuota[]
  trainsOnData: TrainingPolicy
  trainingNote: string
  /** How work can go on at the user's expense once the plan runs out, and where to check it. */
  overflow?: string
  models: AccessModelEntry[]
  notes?: string[]
  evidence: EvidenceRecord
}

export interface Provider {
  id: string
  label: string
  accesses: AccessSpec[]
}

export interface GoalProfile {
  id: GoalId
  label: string
  description: string
  dimensionMultiplier: Partial<Record<Dim, number>>
  /** 1–5; 0 disables the role. */
  roleImportance: Record<RoleId, number>
  effortShift: Partial<Record<RoleId, -1 | 0 | 1>>
  /** A constraint worth offering with this goal. The engine never applies it. */
  suggested?: { budget: BudgetMode }
}

export interface OrchestrationRole {
  id: RoleId
  label: string
  description: string
  /** Phrases used verbatim in the exported routing table. */
  triggers: string[]
  /** Sums to 100. */
  weights: Record<Dim, number>
  minContext: number
  /** Points below the best eligible fit that are still acceptable. */
  floorSlack: number
  /** Rating above which a stronger model adds nothing here. 5 = always worth the best model. */
  enough: Rating
  /** Relative share of the workload, for quota estimates. */
  volume: number
  baseEffort: Effort
}

export interface DispatchRule {
  dispatch: Dispatch
  /** Short mechanism label, e.g. "Codex CLI". */
  via: string
  /** T3 Code provider instance. */
  instance?: string
  /** Option that carries the effort level for this mechanism. */
  effortOption?: string
  /** Prepended to the native model ID, e.g. "anthropic/". */
  modelPrefix?: string
  /** Model IDs this mechanism renames. */
  modelAliases?: Record<string, string>
  /** What the user must have in place for this to work. */
  requirement: string
  /** How a shell calls it. Absent when the harness dispatches the route itself, or cannot. */
  command?: string
  /** What its documentation adds to that command so that it can edit files without asking. */
  unattended?: string
}

export interface HarnessSpec {
  id: HarnessId
  label: string
  description: string
  instructionFile: 'AGENTS.md' | 'CLAUDE.md'
  /** Project folder for native agent files, when the format is documented. */
  agentDir?: string
  /** True when the main session can only run routes the harness dispatches natively. */
  requiresNativeOrchestrator: boolean
  /** The main session always goes through the vendor's servers, whatever model it runs. */
  cloudSession?: true
  /** Several instances of one tool can each hold their own sign-in. */
  multipleSignIns?: true
  /** It can start other agents. Without a shell, every route is a manual handoff. */
  hasShell: boolean
  /** Applies to what it cannot reach on its own: custom models, or an offer without a way in. */
  fallbackDispatch: DispatchRule
  setupNotes: string[]
  sources: string[]
}

// ----------------------------------------------------------------- selection

/** A model the user adds by hand. It has no free-text field, so a share link cannot carry prose. */
export interface CustomModelSpec {
  /** Must match `SAFE_MODEL_ID_PATTERN`. */
  id: string
  family: Family
  kind: AccessKind
  contextTokens: number
  capabilities: CapabilityScores
  trainsOnData: TrainingPolicy
  /** USD per 1M tokens; used only when `kind` is "api". */
  pricing?: { input: number; output: number }
}

export interface UserSelection {
  v: 1
  goal: GoalId
  accessIds: string[]
  /** Accesses the user confirms are opted out of training. */
  trainingOptOutIds: string[]
  customModels: CustomModelSpec[]
  harness: HarnessId
  budget: BudgetMode
  /** Route IDs. Review is not pinnable. */
  pinnedRoutes: Partial<Record<AuthorRoleId, string>>
  localContextTokens: LocalContextTokens
  requireIndependentReview: boolean
  maxConcurrentAgents: number
  allowPaidFallback: boolean
}

export interface PresetSpec {
  id: string
  label: string
  description: string
  /** Presets are examples. They never imply that the user owns these accesses. */
  selection: UserSelection
}

// ---------------------------------------------------------------------- plan

export interface Route {
  /** `accessId/modelId` */
  id: string
  modelId: string
  accessId: string
  nativeId: string
  family: Family
  pool: string
  /** The reseller behind the route, when it can fail for all its models at once. */
  gateway?: string
  dispatch: Dispatch
}

export type Reason =
  | { kind: 'pinned' }
  | { kind: 'only-eligible' }
  | { kind: 'best-fit'; dimension: Dim; rating: Rating }
  | { kind: 'near-best-fit'; dimension: Dim; rating: Rating; bestRouteId: string }
  | { kind: 'spares-quota'; pool: string; insteadOfRouteId: string }
  | { kind: 'no-marginal-cost'; access: 'subscription' | 'free' | 'local' }
  | { kind: 'avoids-cost'; insteadOfRouteId: string }
  /** Ratio of the alternative's task cost to the selected route's. */
  | { kind: 'good-enough'; insteadOfRouteId: string; timesCheaper: number }

export type ExclusionReason =
  | { kind: 'budget' }
  | { kind: 'context'; have: number; need: number }
  | { kind: 'harness'; harness: HarnessId }
  | { kind: 'quality-floor' }

export type TradeOff =
  | 'stronger-fit'
  | 'weaker-fit'
  | 'faster'
  | 'slower'
  | 'paid-per-use'
  | 'no-marginal-cost'
  | 'larger-context'
  | 'other-quota-pool'
  | 'manual-dispatch'

export interface Alternative {
  route: Route
  tradeOffs: TradeOff[]
  /** Effect on the whole plan of forcing this route. "not-compared" = cut before the search. */
  effect: 'better' | 'same' | 'worse' | 'not-compared'
  closeCall: boolean
}

export interface ExcludedRoute {
  route: Route
  reasons: [ExclusionReason, ...ExclusionReason[]]
}

export interface Fallback {
  route: Route
  effort: Effort
  /** Pay-per-use: ask the user before spending. */
  askFirst: boolean
  /** Below the role's quality floor. */
  degraded: boolean
  /** Shares the primary's quota: helps when that model is down, not when the quota is empty. */
  sameQuota: boolean
}

export interface Assignment {
  role: AuthorRoleId
  primary: Route
  effort: Effort
  source: 'auto' | 'pin'
  /** What "Restore automatic routing" returns to. */
  autoRouteId: string
  /** 1–3, most important first. */
  reasons: Reason[]
  closeCall: boolean
  alternatives: Alternative[]
  excluded: ExcludedRoute[]
  fallbacks: Fallback[]
}

export interface UncoveredRole {
  role: AuthorRoleId
  excluded: ExcludedRoute[]
}

export interface ReviewMatrixEntry {
  authorFamily: Family
  /** Roles that reach this family through a primary or a fallback. */
  roles: AuthorRoleId[]
  /** Best first, at most two. Empty when nothing is eligible to review. */
  reviewers: Route[]
  effort: Effort
  /** True when every listed reviewer comes from another family. */
  independent: boolean
  /** "blocked" = another family is owned, but a constraint removes it. */
  status: 'independent' | 'same-family' | 'blocked' | 'none'
  /** Much weaker than the best eligible reviewer. */
  weak: boolean
}

export interface Ratio {
  count: number
  total: number
  /** Role or family IDs, so the UI can focus the matching nodes. */
  missing: string[]
}

export type WarningCode =
  | 'ROLE_UNCOVERED'
  | 'REVIEW_NOT_INDEPENDENT'
  | 'REVIEW_BLOCKED_BY_POLICY'
  | 'REVIEWER_WEAK'
  | 'NO_FALLBACK'
  | 'POOL_OVERCOMMITTED'
  | 'PAID_PRIMARY'
  | 'MODEL_CONDITION'
  | 'SHARED_SIGN_IN'
  | 'CLOUD_SESSION'
  | 'MANUAL_DISPATCH'
  | 'PIN_INELIGIBLE'
  | 'PIN_BELOW_FLOOR'
  | 'TRAINING_OPT_OUT_UNCONFIRMED'
  | 'LOW_CONFIDENCE_MODEL'
  | 'CATALOG_STALE'

export interface DiagnosticWarning {
  code: WarningCode
  severity: 'critical' | 'warning' | 'info'
  roles: RoleId[]
  routeIds: string[]
  message: string
  remedy?: string
}

/** Measurable facts only. There is deliberately no aggregate score. */
export interface PlanDiagnostics {
  /** "draft" when any warning is critical. */
  status: 'ready' | 'draft'
  rolesCovered: Ratio
  independentReviewCount: Ratio
  /** Roles with a non-degraded fallback in another quota pool. */
  fallbackCoverage: Ratio
  /** Primary routes the harness can launch: native + external CLI. */
  enforceableCount: Ratio & { byDispatch: Record<Dispatch, number> }
  warnings: DiagnosticWarning[]
  catalogDate: string
}

export interface OrchestrationPlan {
  schemaVersion: 1
  catalogDate: string
  /** Normalized copy: unknown accesses and unsafe custom models are removed. */
  selection: UserSelection
  assignments: Assignment[]
  uncovered: UncoveredRole[]
  review: ReviewMatrixEntry[]
  /** Every route allowed to review, best first. */
  reviewCandidates: Route[]
  /** The only routes allowed to see sensitive data. */
  protectedLane: Route[]
  diagnostics: PlanDiagnostics
}

// ------------------------------------------------------------------- exports

export interface ExportFile {
  path: string
  content: string
}

export interface ExportArtifacts {
  /** AGENTS.md or CLAUDE.md, depending on the harness. */
  instructions: ExportFile
  skill: ExportFile
  json: ExportFile
  /** Everything in the bundle, the three files above included. */
  files: ExportFile[]
  zipName: string
  setupPrompt: string
  /** False while the plan is a draft. */
  deployable: boolean
}

// ---------------------------------------------------------------- simulation

export interface SimulationScenario {
  primaryUnavailable: boolean
  /** Exhausts the whole quota pool of the role's primary route. */
  quotaExhausted: boolean
  /** Restricts every step to the protected lane. */
  sensitiveInput: boolean
  /** The user asks for a review, which only critical work gets otherwise. */
  reviewRequested: boolean
}

export interface SampleTask {
  id: string
  label: string
  text: string
}

export interface MatchedTerm {
  term: string
  role: AuthorRoleId
  weight: number
}

export interface TaskClassification {
  /** True when the user picked the type of work instead of relying on keywords. */
  chosen?: true
  role: AuthorRoleId
  confidence: Confidence
  /** True when confidence is low and the orchestrator triages the task itself. */
  triaged: boolean
  /** Terms that support the selected role, or every match when triaged. */
  matchedTerms: MatchedTerm[]
}

export type SimulationStepKind = 'classify' | 'reroute' | 'execute' | 'review' | 'return' | 'blocked'

export interface SimulationStep {
  index: number
  kind: SimulationStepKind
  role: RoleId
  route: Route | null
  /** Graph node and edge to highlight; IDs match `GraphLayout`. */
  nodeId: string | null
  edgeId: string | null
  title: string
  detail: string
  /** The step switches to a pay-per-use route, so the user must approve it first. */
  askFirst: boolean
}

export interface SimulationResult {
  task: string
  scenario: SimulationScenario
  classification: TaskClassification
  status: 'completed' | 'blocked'
  steps: SimulationStep[]
  orchestrator: Route | null
  author: Route | null
  /** False when a passing test is enough. */
  reviewNeeded: boolean
  reviewer: Route | null
  usedFallback: boolean
  independentReview: boolean
}

// --------------------------------------------------------------------- graph

export type GraphColumnId = 'orchestration' | 'specialists' | 'review' | 'fallbacks'
export type GraphNodeState = 'assigned' | 'direct-work' | 'uncovered' | 'same-family' | 'blocked' | 'none'

export interface GraphNode {
  id: string
  kind: 'orchestrator' | 'junction' | 'specialist' | 'reviewer' | 'fallback'
  column: GraphColumnId
  /** Role whose lane this node sits in. */
  role: AuthorRoleId
  lane: number
  x: number
  y: number
  width: number
  height: number
  route: Route | null
  effort: Effort | null
  state: GraphNodeState
  pinned: boolean
  /** Fallbacks beyond the one shown ("+1"). */
  extraCount: number
  /** Fallback that shares the primary's quota, so it does not help when that quota is empty. */
  outageOnly: boolean
  /** On the simulated path. */
  active: boolean
}

export interface GraphEdge {
  id: string
  kind: 'delegation' | 'review' | 'fallback' | 'fallback-review'
  from: string
  to: string
  role: AuthorRoleId
  /** SVG path data. */
  path: string
  /** "on-demand" edges stay hidden until the lane is selected or simulated. */
  visibility: 'default' | 'on-demand'
  /** fallback-review only: the reviewer that applies once the fallback is the author. */
  reviewerRouteId: string | null
  active: boolean
}

export interface GraphColumn {
  id: GraphColumnId
  label: string
  x: number
  width: number
}

export interface GraphLayout {
  width: number
  height: number
  laneHeight: number
  columns: GraphColumn[]
  lanes: { role: AuthorRoleId; index: number; y: number; height: number }[]
  nodes: GraphNode[]
  edges: GraphEdge[]
}
