import type { AccessKind, Confidence, Reach, SeparateQuota, TrainingPolicy } from '../types.ts'

/** One offer, in one place: what it costs, what it serves, how it is reached, and where that was read. */
export interface Offer {
  id: string
  label: string
  kind: AccessKind
  reach: Reach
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
  /** Data policies that differ from the access, by model ID. For information only. */
  modelNotes?: Record<string, string>
  notes?: string[]
  confidence?: Confidence
  sources: string[]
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
const MISTRAL_PREVIEW = { 'mistral-5-flash': 'Mistral 5 Flash is a public preview: Mistral may train on its data, even after an opt-out.' }
const MISTRAL_TERMS = 'https://legal.mistral.ai/terms/commercial-terms-of-service'

const OPT_OUT = 'May be used for training unless you opt out in the provider settings.'
const API_NO_TRAINING = 'API inputs are not used for training by default.'
const LOCAL = 'Nothing leaves your machine.'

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

/**
 * Claude plans also open in OpenCode through its Claude Agent connector, which runs the
 * signed-in Claude Code and names the models its own way.
 */
const CLAUDE_PLAN: Reach = {
  tool: 'claude',
  opencode: {
    provider: 'claude-agent',
    via: 'OpenCode · Claude Agent',
    connect: 'Signed in with `claude auth login`, then Claude Agent connected in OpenCode.',
    aliases: { 'claude-fable-5-2': 'fable', 'claude-opus-5-6': 'opus', 'claude-sonnet-5-6': 'sonnet', 'claude-haiku-5-5': 'haiku' },
  },
}
const CHATGPT_PLAN: Reach = { tool: 'codex', opencode: { provider: 'openai', connect: 'Signed in with ChatGPT in OpenCode.' } }
const COPILOT: Reach = { tool: 'copilot', opencode: { provider: 'github-copilot', connect: 'Signed in with GitHub Copilot in OpenCode.' } }
const OLLAMA: Reach = { opencode: { provider: 'ollama' } }

/** Offers grouped by who sells them, in the order of the picker. */
export const OFFERS: { id: string; label: string; accesses: Offer[] }[] = [
  {
    id: 'anthropic',
    label: 'Anthropic',
    accesses: [
      {
        id: 'claude-pro', label: 'Claude Pro', kind: 'subscription', price: '$20/month',
        reach: CLAUDE_PLAN,
        capacity: 600, training: 'opt-out', trainingNote: OPT_OUT, models: CLAUDE_CORE, sources: CLAUDE_PLANS,
        notes: ['Fable 5.2 is not included. It needs paid usage credits on this plan.'],
      },
      {
        id: 'claude-max', label: 'Claude Max', kind: 'subscription', price: 'from $100/month',
        reach: CLAUDE_PLAN,
        capacity: 3000, training: 'opt-out', trainingNote: OPT_OUT, models: CLAUDE_ALL, sources: CLAUDE_PLANS,
        notes: ['Fable 5.2 can use at most half of the weekly limits.'],
      },
      {
        id: 'anthropic-api', label: 'Anthropic API', kind: 'api', price: 'pay per use',
        reach: { tool: 'claude', opencode: { provider: 'anthropic' } },
        capacity: null, training: 'no', trainingNote: API_NO_TRAINING, models: CLAUDE_ALL,
        sources: ['https://platform.claude.com/docs/en/about-claude/models/overview'],
      },
    ],
  },
  {
    id: 'openai',
    label: 'OpenAI',
    accesses: [
      {
        id: 'chatgpt-plus', label: 'ChatGPT Plus', kind: 'subscription', price: '$20/month',
        reach: CHATGPT_PLAN,
        capacity: 600, training: 'opt-out', trainingNote: OPT_OUT, models: GPT_ALL, drains: CHATGPT_DRAINS, sources: CHATGPT_PLANS,
      },
      {
        id: 'chatgpt-pro', label: 'ChatGPT Pro', kind: 'subscription', price: 'from $100/month',
        reach: CHATGPT_PLAN,
        capacity: 3000, training: 'opt-out', trainingNote: OPT_OUT, models: GPT_ALL, drains: CHATGPT_DRAINS, sources: CHATGPT_PLANS,
      },
      {
        id: 'openai-api', label: 'OpenAI API', kind: 'api', price: 'pay per use',
        reach: { tool: 'codex', opencode: { provider: 'openai' } },
        capacity: null, training: 'no', trainingNote: API_NO_TRAINING, models: GPT_ALL,
        sources: ['https://developers.openai.com/api/docs/pricing'],
      },
    ],
  },
  {
    id: 'google',
    label: 'Google',
    accesses: [
      {
        id: 'google-ai-pro', label: 'Google AI Pro', kind: 'subscription', price: '$19.99/month',
        reach: { tool: 'antigravity' },
        capacity: 600, training: 'opt-out', trainingNote: 'Opt out with the telemetry toggle in Antigravity.',
        models: GOOGLE_PAID, confidence: 'medium', sources: GOOGLE_PLANS,
        ...googleQuotas('google-ai-pro', 'Google AI Pro'),
        notes: [GOOGLE_CLAUDE_NOTE, 'Standard trials include only Gemini Helium and Gemini Hydrogen. Trials bundled with an eligible device add Neon and Carbon.'],
      },
      {
        id: 'google-ai-ultra', label: 'Google AI Ultra', kind: 'subscription',
        reach: { tool: 'antigravity' },
        price: 'from $99.99/month', capacity: 3000, training: 'opt-out',
        trainingNote: 'Opt out with the telemetry toggle in Antigravity.',
        models: GOOGLE_PAID, confidence: 'medium', sources: GOOGLE_PLANS,
        ...googleQuotas('google-ai-ultra', 'Google AI Ultra'), notes: [GOOGLE_CLAUDE_NOTE],
      },
      {
        id: 'antigravity-free', label: 'Antigravity Free', kind: 'free', price: 'free',
        reach: { tool: 'antigravity' },
        capacity: 100, training: 'opt-out', trainingNote: 'Opt out with the telemetry toggle in Antigravity.',
        models: GEMINI_FREE, sources: GOOGLE_PLANS,
      },
      {
        id: 'gemini-api', label: 'Gemini API', kind: 'api', price: 'pay per use',
        reach: { opencode: { provider: 'google' } },
        capacity: null, training: 'no', trainingNote: API_NO_TRAINING, models: GEMINI_ALL, sources: GOOGLE_API,
      },
      {
        id: 'gemini-api-free', label: 'Gemini API free tier', kind: 'free', price: 'free',
        reach: { opencode: { provider: 'google' } },
        capacity: 100, training: 'yes', trainingNote: 'Free-tier content is used to improve Google products.',
        models: GEMINI_FREE, sources: GOOGLE_API,
      },
    ],
  },
  {
    id: 'github',
    label: 'GitHub Copilot',
    accesses: [
      {
        id: 'copilot-pro', label: 'GitHub Copilot Pro', kind: 'subscription', price: '$10/month',
        reach: COPILOT,
        capacity: 300, training: 'opt-out', trainingNote: OPT_OUT, models: COPILOT_PRO, nativeIds: COPILOT_IDS, sources: COPILOT_PLANS,
      },
      {
        id: 'copilot-pro-plus', label: 'GitHub Copilot Pro+', kind: 'subscription',
        reach: COPILOT,
        price: '$39/month', capacity: 1400, training: 'opt-out', trainingNote: OPT_OUT, models: COPILOT_PRO_PLUS,
        nativeIds: COPILOT_IDS, sources: COPILOT_PLANS,
      },
      {
        id: 'copilot-max', label: 'GitHub Copilot Max', kind: 'subscription',
        reach: COPILOT,
        price: '$100/month', capacity: 4000, training: 'opt-out', trainingNote: OPT_OUT, models: COPILOT_PRO_PLUS,
        nativeIds: COPILOT_IDS, sources: COPILOT_PLANS,
      },
    ],
  },
  {
    id: 'mistral',
    label: 'Mistral',
    accesses: [
      {
        id: 'mistral-vibe-pro', label: 'Mistral Vibe Pro', kind: 'subscription',
        reach: { tool: 'vibe' },
        price: '$14.99/month', capacity: 450, training: 'opt-out', trainingNote: OPT_OUT,
        models: ['mistral-5-flash', 'mistral-large-4-0'], modelNotes: MISTRAL_PREVIEW, confidence: 'medium',
        sources: ['https://mistral.ai/pricing/', 'https://mistral.ai/news/mistral-5/', 'https://docs.mistral.ai/llms/vibe/llms-full.txt', MISTRAL_TERMS],
        notes: ['The Vibe CLI does not include Mistral Medium 3.5 on Free or Pro plans.'],
      },
      {
        id: 'mistral-api', label: 'Mistral API', kind: 'api', price: 'pay per use',
        reach: { opencode: { provider: 'mistral', aliases: { 'mistral-large-4-0': 'mistral-large-4' } } },
        capacity: null, training: 'no', trainingNote: API_NO_TRAINING,
        models: ['mistral-5-flash', 'mistral-large-4-0', 'mistral-medium-latest'], modelNotes: MISTRAL_PREVIEW,
        sources: ['https://docs.mistral.ai/models', MISTRAL_TERMS],
      },
    ],
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    accesses: [
      {
        id: 'deepseek-api', label: 'DeepSeek API', kind: 'api', price: 'pay per use',
        reach: { opencode: { provider: 'deepseek' } },
        capacity: null, training: 'unknown', trainingNote: 'No clear training policy found, so it is never cleared for sensitive data.',
        models: ['deepseek-flash'], sources: ['https://api-docs.deepseek.com/quick_start/pricing'],
      },
    ],
  },
  {
    id: 'opencode',
    label: 'OpenCode',
    accesses: [
      {
        id: 'opencode-free', label: 'OpenCode Free', kind: 'free', price: 'free, limited time',
        reach: { opencode: { provider: 'opencode', connect: 'OpenCode Zen connected.' } },
        capacity: 100, training: 'no', trainingNote: 'OpenCode Zen states that this model does not train on your data.',
        models: ['deepseek-flash'], nativeIds: { 'deepseek-flash': 'deepseek-v4.1-flash-free' },
        sources: ['https://opencode.ai/docs/zen/'], notes: ['Only available through OpenCode.'],
      },
    ],
  },
  {
    id: 'local',
    label: 'Local models',
    accesses: [
      {
        id: 'local-muse-glimmer', label: 'Local Muse Glimmer 1.5 (Ollama)', kind: 'local',
        reach: OLLAMA,
        price: 'your hardware', capacity: null, pool: 'local', training: 'no', trainingNote: LOCAL,
        models: ['muse-glimmer-1.5:30b'], sources: ['https://ollama.com/library/muse-glimmer-1.5'],
        notes: ['Needs about 19 GB of memory, plus context.'],
      },
      {
        id: 'local-qwen4', label: 'Local Qwen4 (Ollama)', kind: 'local', price: 'your hardware',
        reach: OLLAMA,
        capacity: null, pool: 'local', training: 'no', trainingNote: LOCAL, models: ['qwen4:35b-a3b'],
        sources: ['https://ollama.com/library/qwen4'], notes: ['Needs about 37 GB of memory, plus context.'],
      },
      {
        id: 'local-qwen3.8', label: 'Local Qwen3.8 (Ollama)', kind: 'local', price: 'your hardware',
        reach: OLLAMA,
        capacity: null, pool: 'local', training: 'no', trainingNote: LOCAL, models: ['qwen3.8:27b'],
        sources: ['https://ollama.com/library/qwen3.8'], notes: ['Needs about 19 GB of memory, plus context.'],
      },
    ],
  },
]
