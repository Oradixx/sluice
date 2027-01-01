import type {
  CapabilityScores,
  Confidence,
  Effort,
  EvidenceRecord,
  Family,
  ModelPricing,
  ModelSpec,
  Rating,
} from '../types.ts'
import { CATALOG_DATE } from './meta.ts'

const ALL_EFFORTS: [Effort, ...Effort[]] = ['low', 'medium', 'high', 'max']
const UP_TO_HIGH: [Effort, ...Effort[]] = ['low', 'medium', 'high']

const SOURCES = {
  anthropic: ['https://platform.claude.com/docs/en/about-claude/models/overview'],
  openai: ['https://developers.openai.com/api/docs/pricing'],
  google: ['https://aistudio.google.com/docs/pricing'],
  mistral: ['https://docs.mistral.ai/models'],
  mistralLarge4: [
    'https://docs.mistral.ai/studio-api/conversations/reasoning/adjustable',
    'https://docs.mistral.ai/resources/release-notes/2026-10-29-mistral-large-4-reasoning-effort-update',
  ],
  mistralMedium: [
    'https://docs.mistral.ai/models/mistral-medium-3-5-26-04',
    'https://docs.mistral.ai/inference/model-lifecycle',
    'https://docs.mistral.ai/llms/vibe/llms-full.txt',
  ],
  mistral5: [
    'https://docs.mistral.ai/models/mistral-5-flash',
    'https://mistral.ai/news/mistral-5/',
    'https://huggingface.co/mistralai/NemoChonk-Flash-422B-A24B-Preview',
  ],
  deepseek: ['https://api-docs.deepseek.com/quick_start/pricing'],
  zai: ['https://docs.z.ai/guides/overview/pricing'],
  moonshot: ['https://platform.kimi.ai/docs/pricing'],
  minimax: ['https://platform.minimax.io/docs/pricing/overview'],
  alibaba: ['https://www.alibabacloud.com/help/en/model-studio/model-pricing'],
  xai: ['https://docs.grok.com/developers/pricing'],
  metaApi: ['https://dev.meta.ai/docs/pricing-rate-limits'],
  stepfun: ['https://platform.stepfun.ai/docs/en/guides/pricing/details'],
  subq: ['https://docs.subq.ai/'],
  zen: ['https://opencode.ai/docs/console/models/'],
  llmgateway: ['https://devpass.llmgateway.io/models', 'https://api.llmgateway.io/v1/models'],
  gateway: ['https://vercel.com/ai-gateway/models'],
  copilot: ['https://docs.github.com/en/copilot/reference/ai-models/supported-models'],
  qwen4: ['https://ollama.com/library/qwen4', 'https://docs.ollama.com/context-length'],
  qwen38: ['https://ollama.com/library/qwen3.8', 'https://docs.ollama.com/context-length'],
  museGlimmer: ['https://ollama.com/library/muse-glimmer-1.5', 'https://docs.ollama.com/context-length'],
  ratings: [
    'https://artificialanalysis.ai/leaderboards/models',
    'https://artificialanalysis.ai/agents/coding-agents',
    'https://epoch.ai/benchmarks',
    'https://livebench.ai/',
    'https://cognition.com/frontiercode',
    'https://www.tbench.ai/',
    'https://swe-rebench.com/',
    'https://artificialanalysis.ai/evaluations/omniscience',
    'https://contralabs.com/frontierdesign/leaderboard',
    'https://intelligence.ai/leaderboard/code/website',
    'https://arena.ai/leaderboard/code/webdev',
    'https://arena.ai/leaderboard/chat/text/industry-writing-and-literature-and-language',
  ],
}

/**
 * How to rate a model. Compare all models on the same independent boards. Vendor claims do
 * not count. The engine assigns low to high effort, so a score at the maximum is not enough.
 * - reasoning: Artificial Analysis Intelligence Index and HLE-Diamond, Epoch Capabilities
 *   Index, LiveBench, ARC-AGI-2, SimpleBench.
 * - coding: FrontierCode 2.0, Terminal-Bench 4.1, LiveBench, SWE-rebench.
 * - agentic: Coding Agent Index, AutomationBench, GDPval, Briefcase, CalendarBench, Vending-Bench.
 * - design: human votes only, from Contra, Design Arena and Arena WebDev.
 * - writing: Arena writing boards, then the Lech Mazur story benchmark.
 * - research: AA-Omniscience, Arena factuality, FACTS, GDP.pdf, MLCR.
 * - speed: output speed and measured time per task, compared at equal effort.
 * - taskCost: Artificial Analysis cost per task. When a model is only on its Coding Agent Index,
 *   divide that cost by 250, the median ratio among models on both boards, and list the effort
 *   in `estimatedCost`. Token prices mislead: Gemini 4 Carbon has
 *   half the token price of GPT-6.3 Astra, but costs six times more per task at medium.
 * Change a rating only when a clear gap separates the model from its old level at every
 * measured effort, and when the result survives leaving out most boards in turn, both
 * versions of the Arena text scores (with and without style control) and another way to
 * combine the boards. A score at the maximum alone never raises a rating. Evidence from a
 * single platform moves a rating by one step at most. Without scores, use judgment.
 * Left unchanged on purpose:
 * - Claude Opus 5.5, coding: level with the best at maximum effort, behind Gemini 4 Neon at
 *   high and medium. At 4 it would tie with Claude Sonnet 5.5, which is far behind it there.
 * - Claude Sonnet 5.5: close to Claude Opus 5.5 at maximum effort, far behind at medium.
 * - Mistral 5 Flash, agentic: strong, but only measured at maximum effort.
 * - GPT-6.2 Sol and GPT-6.1 Terra, speed: few tokens per second, but short time per task.
 */
const RATINGS_NOTE =
  'Bucketed from independent public benchmarks where a score exists, with human votes for design. The rest is editorial judgment.'

/** Order: reasoning, coding, agentic, design, writing, research, speed. */
function scores(...r: [Rating, Rating, Rating, Rating, Rating, Rating, Rating]): CapabilityScores {
  const [reasoning, coding, agentic, design, writing, research, speed] = r
  return { reasoning, coding, agentic, design, writing, research, speed }
}

function facts(confidence: Confidence, sources: string[], note?: string): EvidenceRecord {
  return { confidence, asOf: CATALOG_DATE, sources, ...(note ? { note } : {}) }
}

function ratings(confidence: Confidence, note = ''): EvidenceRecord {
  return { confidence, asOf: CATALOG_DATE, sources: SOURCES.ratings, note: note ? `${RATINGS_NOTE} ${note}` : RATINGS_NOTE }
}

function openai(
  id: string,
  label: string,
  input: number,
  output: number,
  capabilities: CapabilityScores,
  [low, medium, high]: [number, number, number],
): ModelSpec {
  return {
    id,
    label,
    family: 'openai' satisfies Family,
    contextTokens: 1_050_000,
    efforts: ALL_EFFORTS,
    capabilities,
    pricing: longContext(input, output),
    taskCost: { low, medium, high },
    evidence: { facts: facts('high', SOURCES.openai), ratings: ratings('medium') },
  }
}

/** OpenAI: input doubles and output is 1.5× above 272K tokens. */
function longContext(input: number, output: number): ModelPricing {
  return { input, output, longContext: { aboveTokens: 272_000, input: input * 2, output: output * 1.5 } }
}

type Costs = Partial<Record<Effort, number>>
/** For a model whose facts all come from one or two pages of its lab. */
function model(
  family: Family,
  id: string,
  label: string,
  [input, output]: [number, number],
  contextTokens: number,
  efforts: [Effort, ...Effort[]],
  capabilities: CapabilityScores,
  confidence: Confidence,
  sources: string[],
  {
    cost,
    estimated,
    fact,
    rating,
    longContext,
  }: { cost?: Costs; estimated?: Effort[]; fact?: string; rating?: string; longContext?: ModelPricing['longContext'] } = {},
): ModelSpec {
  return {
    id,
    label,
    family,
    contextTokens,
    efforts,
    capabilities,
    pricing: { input, output, ...(longContext ? { longContext } : {}) },
    ...(cost ? { taskCost: cost } : {}),
    ...(estimated ? { estimatedCost: estimated } : {}),
    evidence: {
      facts: facts('high', sources, fact),
      ratings: ratings(
        confidence,
        [rating, estimated ? `Estimated cost per task at ${estimated.join(', ')} effort.` : ''].filter(Boolean).join(' '),
      ),
    },
  }
}
const LOW_HIGH_MAX: [Effort, ...Effort[]] = ['low', 'high', 'max']
/** These models only switch reasoning on or off, so "high" stands for on. */
const ON: [Effort, ...Effort[]] = ['high']
const MILLION = 1_000_000
const FULL_MILLION = 1_048_576

export const MODELS: ModelSpec[] = [
  {
    id: 'claude-fable-5-2',
    label: 'Claude Fable 5.2',
    family: 'anthropic',
    contextTokens: 1_000_000,
    efforts: ALL_EFFORTS,
    capabilities: scores(5, 5, 5, 4, 5, 5, 2),
    pricing: { input: 8, output: 40 },
    taskCost: { low: 3.74, medium: 4.61, high: 11.0 },
    evidence: {
      facts: facts('high', SOURCES.anthropic, 'Requires 30-day data retention on the API.'),
      ratings: ratings('medium'),
    },
  },
  {
    id: 'claude-opus-5-6',
    label: 'Claude Opus 5.6',
    family: 'anthropic',
    contextTokens: 1_000_000,
    efforts: ALL_EFFORTS,
    capabilities: scores(5, 5, 5, 4, 5, 4, 3),
    pricing: { input: 4, output: 20 },
    taskCost: { low: 1.44, medium: 1.62, high: 2.20, max: 11.56 },
    evidence: {
      facts: facts('high', [...SOURCES.anthropic, 'https://platform.claude.com/docs/en/models/opus-5-6/migration-guide'],
        'Requires 30-day data retention on the API unless eligible for Zero Data Retention.'),
      ratings: ratings('medium'),
    },
  },
  {
    id: 'claude-sonnet-5-6',
    label: 'Claude Sonnet 5.6',
    family: 'anthropic',
    contextTokens: 1_000_000,
    efforts: ALL_EFFORTS,
    capabilities: scores(4, 4, 4, 4, 4, 4, 3),
    pricing: { input: 2, output: 10 },
    taskCost: { low: 0.56, medium: 0.74, high: 1.42, max: 7.89 },
    evidence: { facts: facts('high', SOURCES.anthropic), ratings: ratings('medium') },
  },
  {
    id: 'claude-opus-5-5',
    supersededBy: 'claude-opus-5-6',
    label: 'Claude Opus 5.5',
    family: 'anthropic',
    contextTokens: 1_000_000,
    efforts: ALL_EFFORTS,
    capabilities: scores(4, 5, 5, 4, 5, 4, 3),
    pricing: { input: 4, output: 20 },
    taskCost: { low: 1.16, medium: 2.91, high: 4.17 },
    evidence: { facts: facts('high', SOURCES.anthropic), ratings: ratings('medium') },
  },
  {
    id: 'claude-sonnet-5-5',
    supersededBy: 'claude-sonnet-5-6',
    label: 'Claude Sonnet 5.5',
    family: 'anthropic',
    contextTokens: 1_000_000,
    efforts: ALL_EFFORTS,
    capabilities: scores(4, 4, 4, 4, 4, 4, 3),
    pricing: { input: 2, output: 10 },
    taskCost: { low: 0.63, medium: 0.94, high: 1.98 },
    evidence: { facts: facts('high', SOURCES.anthropic), ratings: ratings('medium') },
  },
  {
    id: 'claude-haiku-5-5',
    label: 'Claude Haiku 5.5',
    family: 'anthropic',
    contextTokens: 1_000_000,
    efforts: ALL_EFFORTS,
    capabilities: scores(3, 3, 3, 2, 3, 3, 5),
    pricing: { input: 0.1, output: 0.5, longContext: { aboveTokens: 100_000, input: 0.5, output: 2.5 } },
    taskCost: { low: 0.18, medium: 0.46, high: 0.84 },
    evidence: { facts: facts('high', SOURCES.anthropic), ratings: ratings('medium') },
  },
  openai('gpt-6.3-astra', 'GPT-6.3 Astra', 8, 40, scores(5, 5, 5, 5, 5, 5, 3), [0.41, 1.2, 2.39]),
  openai('gpt-6.2-sol', 'GPT-6.2 Sol', 2, 10, scores(4, 4, 4, 4, 3, 4, 4), [0.22, 0.47, 0.65]),
  openai('gpt-6.1-terra', 'GPT-6.1 Terra', 1, 5, scores(3, 3, 4, 3, 3, 3, 4), [0.08, 0.2, 0.31]),
  openai('gpt-6-luna', 'GPT-6 Luna', 0.1, 0.5, scores(2, 2, 2, 2, 2, 2, 5), [0.01, 0.05, 0.11]),
  {
    id: 'gemini-4-carbon',
    label: 'Gemini 4 Carbon',
    family: 'google',
    contextTokens: 1_000_000,
    efforts: UP_TO_HIGH,
    capabilities: scores(4, 4, 5, 4, 5, 5, 2),
    pricing: { input: 4, output: 20 },
    taskCost: { low: 8.01, medium: 7.53, high: 8.8 },
    evidence: { facts: facts('high', SOURCES.google), ratings: ratings('medium') },
  },
  {
    id: 'gemini-4-neon',
    label: 'Gemini 4 Neon',
    family: 'google',
    contextTokens: 1_000_000,
    efforts: UP_TO_HIGH,
    capabilities: scores(5, 4, 5, 4, 4, 5, 3),
    pricing: { input: 3, output: 15 },
    taskCost: { low: 1.02, medium: 2.18, high: 4.39 },
    evidence: { facts: facts('high', SOURCES.google), ratings: ratings('medium') },
  },
  {
    id: 'gemini-helium',
    label: 'Gemini Helium',
    family: 'google',
    contextTokens: 1_000_000,
    efforts: UP_TO_HIGH,
    capabilities: scores(4, 4, 4, 3, 4, 4, 5),
    pricing: { input: 1.5, output: 7.5 },
    taskCost: { low: 0.21, medium: 0.91, high: 2.28 },
    evidence: { facts: facts('high', SOURCES.google), ratings: ratings('medium') },
  },
  {
    id: 'gemini-4-hydrogen',
    label: 'Gemini 4 Hydrogen',
    family: 'google',
    contextTokens: 1_000_000,
    efforts: UP_TO_HIGH,
    capabilities: scores(4, 3, 4, 3, 4, 4, 4),
    pricing: { input: 1.5, output: 7.5 },
    taskCost: { low: 0.41, medium: 0.9, high: 2.17 },
    evidence: { facts: facts('medium', SOURCES.google), ratings: ratings('medium') },
  },
  {
    id: 'mistral-5-flash',
    label: 'Mistral 5 Flash',
    family: 'mistral',
    contextTokens: 1_000_000,
    efforts: ['low', 'high', 'max'],
    capabilities: scores(3, 3, 3, 3, 3, 3, 4),
    pricing: { input: 0.21, output: 0.6 },
    taskCost: { max: 0.99 },
    evidence: {
      facts: facts('high', SOURCES.mistral5, 'Public preview.'),
      ratings: ratings('medium'),
    },
  },
  {
    id: 'mistral-large-4-0',
    label: 'Mistral Large 4',
    family: 'mistral',
    contextTokens: 1_000_000,
    efforts: ['low', 'medium', 'high'],
    capabilities: scores(2, 3, 3, 3, 3, 3, 3),
    pricing: { input: 0.7, output: 2.1 },
    taskCost: { high: 2.77 },
    evidence: {
      facts: facts(
        'high',
        [...SOURCES.mistral, ...SOURCES.mistralLarge4],
        'reasoning_effort accepts low, medium and high (default high). none, minimal, xhigh and max return HTTP 400.',
      ),
      ratings: ratings('low'),
    },
  },
  {
    id: 'mistral-medium-latest',
    label: 'Mistral Medium 3.5',
    family: 'mistral',
    contextTokens: 256_000,
    efforts: ['high'],
    capabilities: scores(1, 2, 2, 1, 3, 2, 3),
    pricing: { input: 1.5, output: 7.5 },
    deprecated: {
      retiresOn: '2027-04-30',
      note: 'The model card lists mistral-medium-latest as deprecated, but no source gives a retirement date, so this one is a placeholder. Mistral 5 Flash is cheaper and scores higher.',
    },
    evidence: {
      facts: facts('medium', [...SOURCES.mistral, ...SOURCES.mistralMedium], 'Retirement date not confirmed; the legal governance page still lists Medium 3.5 as active.'),
      ratings: ratings('low'),
    },
  },
  {
    id: 'deepseek-flash',
    label: 'DeepSeek V4.1 Flash',
    family: 'deepseek',
    contextTokens: 1_000_000,
    efforts: ['low', 'high', 'max'],
    capabilities: scores(3, 3, 4, 3, 3, 3, 5),
    pricing: { input: 0.3, output: 1.2, note: 'Peak-hour price.' },
    taskCost: { high: 0.96 },
    evidence: { facts: facts('high', SOURCES.deepseek), ratings: ratings('medium') },
  },
  model('mistral', 'mistral-5-nano', 'Mistral 5 Nano', [0.105, 0.3], FULL_MILLION, LOW_HIGH_MAX, scores(2, 3, 3, 3, 2, 2, 5), 'low', SOURCES.mistral, {
    cost: { max: 0.57 }, fact: 'Public preview.',
  }),
  model('zai', 'glm-5.4', 'GLM-5.4', [1.4, 4.4], MILLION, LOW_HIGH_MAX, scores(3, 3, 3, 3, 3, 3, 3), 'medium', SOURCES.zai, {
    cost: { low: 8.42, high: 8.9, max: 9.25 }, estimated: ['high'],
  }),
  // Not superseded by GLM-5.4: several plans include far more of it.
  model('zai', 'glm-5.3', 'GLM-5.3', [1.4, 4.4], MILLION, LOW_HIGH_MAX, scores(3, 3, 3, 3, 3, 2, 2), 'low', SOURCES.zai, {
    cost: { max: 6.4 }, estimated: ['max'],
  }),
  model('zai', 'glm-5.3-flash', 'GLM-5.3 Flash', [0.15, 0.5], MILLION, LOW_HIGH_MAX, scores(2, 3, 3, 2, 2, 2, 2), 'medium', SOURCES.zai, {
    cost: { max: 1.26 },
  }),
  model('moonshot', 'kimi-k3.1-pro', 'Kimi K3.1 Pro', [2, 10], FULL_MILLION, LOW_HIGH_MAX, scores(3, 3, 3, 4, 3, 3, 2), 'medium', SOURCES.moonshot, {
    cost: { high: 3.73, max: 4.55 }, estimated: ['high'],
  }),
  model('moonshot', 'kimi-k3.2-flash', 'Kimi K3.2 Flash', [0.3, 1.2], FULL_MILLION, LOW_HIGH_MAX, scores(3, 3, 4, 3, 3, 3, 4), 'medium', SOURCES.moonshot, {
    cost: { low: 0.24, medium: 0.4, high: 0.55, max: 1.13 },
  }),
  model('minimax', 'minimax-m4', 'MiniMax M4', [0.8, 3.1], MILLION, ALL_EFFORTS, scores(3, 3, 4, 4, 3, 3, 3), 'medium', SOURCES.minimax, {
    cost: { low: 1.19, medium: 1.4, high: 1.6, max: 1.8 }, estimated: ['medium', 'high'],
  }),
  model('minimax', 'minimax-m3.1-flash', 'MiniMax M3.1 Flash', [0.15, 0.6], MILLION, ALL_EFFORTS, scores(2, 3, 3, 3, 2, 2, 4), 'low', SOURCES.minimax),
  model('qwen', 'qwen4-max', 'Qwen4 Max', [1.5, 4.5], MILLION, ['low', 'high'], scores(3, 3, 4, 3, 3, 3, 3), 'medium', SOURCES.alibaba, {
    cost: { high: 2.38 },
  }),
  model('xai', 'grok-4.7', 'Grok 4.7', [2, 6], 500_000, UP_TO_HIGH, scores(3, 3, 3, 2, 3, 3, 3), 'low', SOURCES.xai, {
    cost: { max: 17.5 }, estimated: ['max'], longContext: { aboveTokens: 200_000, input: 4, output: 12 },
  }),
  model('meta', 'muse-wonder-1.0', 'Muse Wonder 1.0', [4, 20], FULL_MILLION, ALL_EFFORTS, scores(3, 3, 3, 3, 3, 3, 4), 'medium', SOURCES.metaApi, {
    cost: { high: 5.64, max: 8.32 },
  }),
  model('meta', 'muse-ember-1.1', 'Muse Ember 1.1', [0.07, 0.35], FULL_MILLION, ALL_EFFORTS, scores(3, 3, 3, 3, 3, 3, 5), 'medium', SOURCES.metaApi, {
    cost: { high: 0.07, max: 0.09 },
  }),
  model('xiaomi', 'mimo-v2.6-pro', 'MiMo V2.6 Pro', [0.435, 0.87], FULL_MILLION, ON, scores(2, 3, 3, 3, 2, 2, 4), 'low', SOURCES.gateway, {
    cost: { high: 0.32 },
  }),
  model('xiaomi', 'mimo-v2.6-flash', 'MiMo V2.6 Flash', [0.14, 0.28], FULL_MILLION, ON, scores(2, 3, 3, 2, 2, 2, 4), 'low', SOURCES.gateway),
  model('stepfun', 'step-5', 'Step 5', [1, 2.7], MILLION, ALL_EFFORTS, scores(3, 3, 3, 3, 3, 3, 4), 'low', SOURCES.stepfun, {
    cost: { high: 1.9 },
  }),
  model('tencent', 'hy4', 'Hy4', [0.834, 2.501], FULL_MILLION, ON, scores(3, 3, 3, 3, 3, 3, 3), 'low', SOURCES.zen, {
    cost: { high: 1.19 },
  }),
  model('tencent', 'hy4.1-flash', 'Hy4.1 Flash', [0.07, 0.281], FULL_MILLION, ON, scores(2, 2, 3, 2, 2, 2, 4), 'low', SOURCES.zen, {
    cost: { high: 0.07 }, rating: 'Measured as Hy4 Flash, before its 4.1 update.',
  }),
  model('subq', 'subq-savant-1.5', 'SubQ Savant 1.5', [0.1, 0.5], 4_194_304, LOW_HIGH_MAX, scores(3, 3, 4, 3, 3, 3, 3), 'low', SOURCES.subq, {
    cost: { high: 0.92 }, fact: 'Early access. Price after the half-price offer that ended on December 27, 2026. Some gateways still apply it.',
  }),
  model('amazon', 'ergo-1.0', 'Ergo 1.0', [1, 3], FULL_MILLION, ALL_EFFORTS, scores(3, 3, 4, 3, 3, 3, 5), 'low', SOURCES.gateway, {
    cost: { high: 2.15 },
  }),
  model('microsoft', 'mai-code-2', 'MAI Code 2', [1, 5], 1_050_000, ALL_EFFORTS, scores(2, 3, 3, 2, 2, 2, 3), 'low', SOURCES.copilot, {
    cost: { max: 0.57 }, estimated: ['max'],
  }),
  model('inclusionai', 'ling-3.3-flash', 'Ling 3.3 Flash', [0.3, 0.9], 262_144, UP_TO_HIGH, scores(3, 3, 4, 2, 3, 3, 4), 'low', SOURCES.llmgateway, {
    cost: { high: 4.58 }, fact: 'Released on December 26, 2026. Gateways serve it with a shorter context than the 1M it was built for.',
  }),
  {
    id: 'muse-glimmer-1.5:30b',
    label: 'Muse Glimmer 1.5 30B (local)',
    family: 'meta',
    contextTokens: null,
    efforts: UP_TO_HIGH,
    capabilities: scores(3, 3, 3, 2, 2, 2, 2),
    pricing: null,
    sizeGb: 19,
    evidence: {
      facts: facts('high', SOURCES.museGlimmer, 'Speed depends on your hardware.'),
      ratings: ratings('low'),
    },
  },
  {
    id: 'qwen4:35b-a3b',
    label: 'Qwen4 35B (local)',
    family: 'qwen',
    contextTokens: null,
    efforts: UP_TO_HIGH,
    capabilities: scores(2, 3, 3, 2, 2, 2, 2),
    pricing: null,
    sizeGb: 37,
    evidence: {
      facts: facts('high', SOURCES.qwen4, 'Speed depends on your hardware.'),
      ratings: ratings('low'),
    },
  },
  {
    id: 'qwen3.8:27b',
    label: 'Qwen3.8 27B (local)',
    family: 'qwen',
    contextTokens: null,
    efforts: UP_TO_HIGH,
    capabilities: scores(2, 2, 2, 2, 2, 2, 2),
    pricing: null,
    sizeGb: 19,
    evidence: {
      facts: facts('high', SOURCES.qwen38, 'Speed depends on your hardware.'),
      ratings: ratings('low'),
    },
  },
]

export const MODEL_BY_ID: ReadonlyMap<string, ModelSpec> = new Map(MODELS.map((m) => [m.id, m]))
