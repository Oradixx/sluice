import type { AccessKind, AccessModelEntry, AccessSpec, Confidence, ModelPricing, SeparateQuota, TrainingPolicy } from '../types.ts'
import { CATALOG_DATE } from './meta.ts'
import { MODEL_BY_ID } from './models.ts'

/** Blended price (3 parts input, 1 part output), USD per 1M tokens. */
export function blendedPrice(pricing: Pick<ModelPricing, 'input' | 'output'> | null): number {
  return pricing ? (3 * pricing.input + pricing.output) / 4 : 0
}

/**
 * Quota drain and cost penalty are *derived estimates*. Most providers don't publish
 * comparable quota units, so capacity comes from the plan price and drain from the API
 * price, unless `drains` holds published limits. Integers keep the optimizer exact.
 */
export function accessEntry(
  modelId: string,
  pricing: Pick<ModelPricing, 'input' | 'output'> | null,
  kind: AccessKind,
  nativeId = modelId,
): AccessModelEntry {
  const price = blendedPrice(pricing)
  return {
    modelId,
    nativeId,
    drain: kind === 'local' ? 0 : Math.round(price * 10),
    costPenalty: kind === 'api' ? Math.min(2000, Math.round(price * 150)) : 0,
  }
}

const CLAUDE_CORE = ['claude-opus-5-6', 'claude-sonnet-5-6', 'claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5']
const CLAUDE_ALL = ['claude-fable-5-2', ...CLAUDE_CORE]
const GPT_ALL = ['gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6.1-terra', 'gpt-6-luna']
const GEMINI_ALL = ['gemini-4-carbon', 'gemini-4-neon', 'gemini-helium', 'gemini-4-hydrogen']
/** Paid Google AI plans also serve these two Claude models in Antigravity. Free plans and trials do not. */
const GOOGLE_CLAUDE = ['claude-opus-5-5', 'claude-sonnet-5-5']
const GOOGLE_PAID = [...GEMINI_ALL, ...GOOGLE_CLAUDE]
const GEMINI_FREE = ['gemini-helium', 'gemini-4-hydrogen']
const COPILOT_PRO = [
  'claude-sonnet-5-6',
  'claude-sonnet-5-5',
  'claude-haiku-5-5',
  'gemini-helium',
  'gemini-4-hydrogen',
  'gpt-6.1-terra',
  'gpt-6-luna',
]
const COPILOT_PRO_PLUS = [
  ...COPILOT_PRO,
  'claude-opus-5-6',
  'claude-opus-5-5',
  'claude-fable-5-2',
  'gpt-6.3-astra',
  'gpt-6.2-sol',
  'gemini-4-carbon',
  'gemini-4-neon',
]

/** Copilot writes Claude versions with a dot, in its CLI and in OpenCode. */
const COPILOT_IDS = {
  'claude-fable-5-2': 'claude-fable-5.2',
  'claude-opus-5-6': 'claude-opus-5.6',
  'claude-opus-5-5': 'claude-opus-5.5',
  'claude-sonnet-5-6': 'claude-sonnet-5.6',
  'claude-sonnet-5-5': 'claude-sonnet-5.5',
  'claude-haiku-5-5': 'claude-haiku-5.5',
}

/**
 * OpenAI publishes local messages per 5 hours on ChatGPT Plus: Astra 18-150, Sol 17-180,
 * Terra 35-285, Luna 350-3,000. Astra has four times the token price of Sol but uses about
 * the same quota per message. Drain is the inverse of the middle of each range, scaled so
 * that Sol keeps its price-based drain. ChatGPT Pro has no published count: same ratios.
 */
const CHATGPT_DRAINS = { 'gpt-6.3-astra': 47, 'gpt-6.2-sol': 40, 'gpt-6.1-terra': 25, 'gpt-6-luna': 2 }

/**
 * Mistral may train on data sent to Preview models, and an opt-out made for its other
 * products does not apply to them (Commercial Terms, section 4.3).
 */
const MISTRAL_PREVIEW: Record<string, TrainingPolicy> = { 'mistral-5-flash': 'yes' }
const MISTRAL_PREVIEW_NOTE = 'Mistral 5 Flash is a public preview: Mistral may train on its data, even after an opt-out.'
const MISTRAL_TERMS = 'https://legal.mistral.ai/terms/commercial-terms-of-service'

const OPT_OUT = 'May be used for training unless you opt out in the provider settings.'
const API_NO_TRAINING = 'API inputs are not used for training by default.'
const LOCAL = 'Nothing leaves your machine.'

interface AccessInput {
  id: string
  providerId: string
  label: string
  kind: AccessKind
  price: string
  capacity: number | null
  training: TrainingPolicy
  trainingNote: string
  models: string[]
  nativeIds?: Record<string, string>
  pool?: string
  poolLabel?: string
  separateQuotas?: SeparateQuota[]
  /** Replaces the price-based drain, by model ID. */
  drains?: Record<string, number>
  /** Replaces the training policy, by model ID. */
  modelTraining?: Record<string, TrainingPolicy>
  notes?: string[]
  confidence?: Confidence
  sources: string[]
}

function access(a: AccessInput): AccessSpec {
  return {
    id: a.id,
    providerId: a.providerId,
    label: a.label,
    kind: a.kind,
    price: a.price,
    capacity: a.capacity,
    pool: a.pool ?? a.id,
    ...(a.poolLabel ? { poolLabel: a.poolLabel } : {}),
    ...(a.separateQuotas ? { separateQuotas: a.separateQuotas } : {}),
    trainsOnData: a.training,
    trainingNote: a.trainingNote,
    models: a.models.map((id) => {
      const entry = accessEntry(id, MODEL_BY_ID.get(id)?.pricing ?? null, a.kind, a.nativeIds?.[id])
      const factor = a.separateQuotas?.find((q) => q.modelIds.includes(id))?.drainFactor ?? 1
      const policy = a.modelTraining?.[id]
      return { ...entry, drain: (a.drains?.[id] ?? entry.drain) * factor, ...(policy ? { trainsOnData: policy } : {}) }
    }),
    ...(a.notes ? { notes: a.notes } : {}),
    evidence: { confidence: a.confidence ?? 'high', asOf: CATALOG_DATE, sources: a.sources },
  }
}

const CLAUDE_PLANS = ['https://claude.com/pricing']
const CHATGPT_PLANS = ['https://learn.chatgpt.com/docs/pricing']
const GOOGLE_PLANS = ['https://antigravity.google/docs/plans', 'https://discuss.ai.google.dev/t/subscription-issue/214377', 'https://antigravity.google/docs/models', 'https://sessionwatcher.com/guides/antigravity-pricing']
const GOOGLE_CLAUDE_NOTE = 'Claude and Gemini have separate limits in Antigravity. Google does not publish the size of either one, and users report that the Claude limit is small.'

/**
 * Antigravity meters Claude apart from Gemini. The factor is a cautious estimate, not a
 * published figure: on Google AI Pro it leaves room for one light Claude role, so Claude
 * serves mostly as a reviewer and a fallback there.
 */
const googleQuotas = (id: string, label: string) => ({
  poolLabel: `${label} (Gemini models)`,
  separateQuotas: [{ pool: `${id}:claude`, label: `${label} (Claude models)`, drainFactor: 6, modelIds: GOOGLE_CLAUDE }],
})
const GOOGLE_API = ['https://aistudio.google.com/docs/pricing']
const COPILOT_PLANS = [
  'https://docs.github.com/en/copilot/get-started/plans',
  'https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-command-reference',
  'https://github.blog/news-insights/company-news/updates-to-github-copilot-interaction-data-usage-policy/',
]

export const ACCESSES: AccessSpec[] = [
  access({
    id: 'claude-pro', providerId: 'anthropic', label: 'Claude Pro', kind: 'subscription', price: '$20/month',
    capacity: 600, training: 'opt-out', trainingNote: OPT_OUT, models: CLAUDE_CORE, sources: CLAUDE_PLANS,
    notes: ['Fable 5.2 is not included. It needs paid usage credits on this plan.'],
  }),
  access({
    id: 'claude-max', providerId: 'anthropic', label: 'Claude Max', kind: 'subscription', price: 'from $100/month',
    capacity: 3000, training: 'opt-out', trainingNote: OPT_OUT, models: CLAUDE_ALL, sources: CLAUDE_PLANS,
    notes: ['Fable 5.2 can use at most half of the weekly limits.'],
  }),
  access({
    id: 'anthropic-api', providerId: 'anthropic', label: 'Anthropic API', kind: 'api', price: 'pay per use',
    capacity: null, training: 'no', trainingNote: API_NO_TRAINING, models: CLAUDE_ALL,
    sources: ['https://platform.claude.com/docs/en/about-claude/models/overview'],
  }),
  access({
    id: 'chatgpt-plus', providerId: 'openai', label: 'ChatGPT Plus', kind: 'subscription', price: '$20/month',
    capacity: 600, training: 'opt-out', trainingNote: OPT_OUT, models: GPT_ALL, drains: CHATGPT_DRAINS, sources: CHATGPT_PLANS,
  }),
  access({
    id: 'chatgpt-pro', providerId: 'openai', label: 'ChatGPT Pro', kind: 'subscription', price: 'from $100/month',
    capacity: 3000, training: 'opt-out', trainingNote: OPT_OUT, models: GPT_ALL, drains: CHATGPT_DRAINS, sources: CHATGPT_PLANS,
  }),
  access({
    id: 'openai-api', providerId: 'openai', label: 'OpenAI API', kind: 'api', price: 'pay per use',
    capacity: null, training: 'no', trainingNote: API_NO_TRAINING, models: GPT_ALL,
    sources: ['https://developers.openai.com/api/docs/pricing'],
  }),
  access({
    id: 'google-ai-pro', providerId: 'google', label: 'Google AI Pro', kind: 'subscription', price: '$19.99/month',
    capacity: 600, training: 'opt-out', trainingNote: 'Opt out with the telemetry toggle in Antigravity.',
    models: GOOGLE_PAID, confidence: 'medium', sources: GOOGLE_PLANS,
    ...googleQuotas('google-ai-pro', 'Google AI Pro'),
    notes: [GOOGLE_CLAUDE_NOTE, 'Standard trials include only Gemini Helium and Gemini Hydrogen. Trials bundled with an eligible device add Neon and Carbon.'],
  }),
  access({
    id: 'google-ai-ultra', providerId: 'google', label: 'Google AI Ultra', kind: 'subscription',
    price: 'from $99.99/month', capacity: 3000, training: 'opt-out',
    trainingNote: 'Opt out with the telemetry toggle in Antigravity.',
    models: GOOGLE_PAID, confidence: 'medium', sources: GOOGLE_PLANS,
    ...googleQuotas('google-ai-ultra', 'Google AI Ultra'), notes: [GOOGLE_CLAUDE_NOTE],
  }),
  access({
    id: 'antigravity-free', providerId: 'google', label: 'Antigravity Free', kind: 'free', price: 'free',
    capacity: 100, training: 'opt-out', trainingNote: 'Opt out with the telemetry toggle in Antigravity.',
    models: GEMINI_FREE, sources: GOOGLE_PLANS,
  }),
  access({
    id: 'gemini-api', providerId: 'google', label: 'Gemini API', kind: 'api', price: 'pay per use',
    capacity: null, training: 'no', trainingNote: API_NO_TRAINING, models: GEMINI_ALL, sources: GOOGLE_API,
  }),
  access({
    id: 'gemini-api-free', providerId: 'google', label: 'Gemini API free tier', kind: 'free', price: 'free',
    capacity: 100, training: 'yes', trainingNote: 'Free-tier content is used to improve Google products.',
    models: GEMINI_FREE, sources: GOOGLE_API,
  }),
  access({
    id: 'copilot-pro', providerId: 'github', label: 'GitHub Copilot Pro', kind: 'subscription', price: '$10/month',
    capacity: 300, training: 'opt-out', trainingNote: OPT_OUT, models: COPILOT_PRO, nativeIds: COPILOT_IDS, sources: COPILOT_PLANS,
  }),
  access({
    id: 'copilot-pro-plus', providerId: 'github', label: 'GitHub Copilot Pro+', kind: 'subscription',
    price: '$39/month', capacity: 1400, training: 'opt-out', trainingNote: OPT_OUT, models: COPILOT_PRO_PLUS,
    nativeIds: COPILOT_IDS, sources: COPILOT_PLANS,
  }),
  access({
    id: 'copilot-max', providerId: 'github', label: 'GitHub Copilot Max', kind: 'subscription',
    price: '$100/month', capacity: 4000, training: 'opt-out', trainingNote: OPT_OUT, models: COPILOT_PRO_PLUS,
    nativeIds: COPILOT_IDS, sources: COPILOT_PLANS,
  }),
  access({
    id: 'mistral-vibe-pro', providerId: 'mistral', label: 'Mistral Vibe Pro', kind: 'subscription',
    price: '$14.99/month', capacity: 450, training: 'opt-out', trainingNote: OPT_OUT,
    models: ['mistral-5-flash', 'mistral-large-4-0'], modelTraining: MISTRAL_PREVIEW, confidence: 'medium',
    sources: ['https://mistral.ai/pricing/', 'https://mistral.ai/news/mistral-5/', 'https://docs.mistral.ai/llms/vibe/llms-full.txt', MISTRAL_TERMS],
    notes: ['The Vibe CLI does not include Mistral Medium 3.5 on Free or Pro plans.', MISTRAL_PREVIEW_NOTE],
  }),
  access({
    id: 'mistral-api', providerId: 'mistral', label: 'Mistral API', kind: 'api', price: 'pay per use',
    capacity: null, training: 'no', trainingNote: API_NO_TRAINING,
    models: ['mistral-5-flash', 'mistral-large-4-0', 'mistral-medium-latest'], modelTraining: MISTRAL_PREVIEW,
    sources: ['https://docs.mistral.ai/models', MISTRAL_TERMS], notes: [MISTRAL_PREVIEW_NOTE],
  }),
  access({
    id: 'deepseek-api', providerId: 'deepseek', label: 'DeepSeek API', kind: 'api', price: 'pay per use',
    capacity: null, training: 'unknown', trainingNote: 'No clear training policy found, so it fails "no training".',
    models: ['deepseek-flash'], sources: ['https://api-docs.deepseek.com/quick_start/pricing'],
  }),
  access({
    id: 'opencode-free', providerId: 'opencode', label: 'OpenCode Free', kind: 'free', price: 'free, limited time',
    capacity: 100, training: 'no', trainingNote: 'OpenCode Zen states that this model does not train on your data.',
    models: ['deepseek-flash'], nativeIds: { 'deepseek-flash': 'deepseek-v4.1-flash-free' },
    sources: ['https://opencode.ai/docs/zen/'], notes: ['Only available through OpenCode.'],
  }),
  access({
    id: 'local-muse-glimmer', providerId: 'local', label: 'Local Muse Glimmer 1.5 (Ollama)', kind: 'local',
    price: 'your hardware', capacity: null, pool: 'local', training: 'no', trainingNote: LOCAL,
    models: ['muse-glimmer-1.5:30b'], sources: ['https://ollama.com/library/muse-glimmer-1.5'],
    notes: ['Needs about 19 GB of memory, plus context.'],
  }),
  access({
    id: 'local-qwen4', providerId: 'local', label: 'Local Qwen4 (Ollama)', kind: 'local', price: 'your hardware',
    capacity: null, pool: 'local', training: 'no', trainingNote: LOCAL, models: ['qwen4:35b-a3b'],
    sources: ['https://ollama.com/library/qwen4'], notes: ['Needs about 37 GB of memory, plus context.'],
  }),
  access({
    id: 'local-qwen3.8', providerId: 'local', label: 'Local Qwen3.8 (Ollama)', kind: 'local', price: 'your hardware',
    capacity: null, pool: 'local', training: 'no', trainingNote: LOCAL, models: ['qwen3.8:27b'],
    sources: ['https://ollama.com/library/qwen3.8'], notes: ['Needs about 19 GB of memory, plus context.'],
  }),
]

export const ACCESS_BY_ID: ReadonlyMap<string, AccessSpec> = new Map(ACCESSES.map((a) => [a.id, a]))

/** The quota pool that a model draws from through an access. */
export const poolOf = (access: AccessSpec, modelId: string): string =>
  access.separateQuotas?.find((q) => q.modelIds.includes(modelId))?.pool ?? access.pool

/** Catalog names for quota pools. Custom pools are absent, because their IDs are not trusted prose. */
export const POOL_LABELS: ReadonlyMap<string, string> = new Map([
  ...ACCESSES.map((a): [string, string] => [a.pool, a.poolLabel ?? a.label]),
  ...ACCESSES.flatMap((a) => (a.separateQuotas ?? []).map((q): [string, string] => [q.pool, q.label])),
  ['local', 'local hardware'],
])
