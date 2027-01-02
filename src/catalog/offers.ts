import type { AccessKind, Confidence, Reach, SeparateQuota, TrainingPolicy } from '../types.ts'

/**
 * One offer, in one place: what it costs, what it serves, how it is reached, and where that
 * was read. Nothing else needs an entry: pickers, dispatch rules and exports derive from it.
 *
 * What gets in, and what was left out and why: `CATALOG.md`.
 */
export interface Offer {
  id: string
  label: string
  /** The end of the label that names the size of the plan. Its last word when absent. */
  tier?: string
  /** One of the offers most people have: pickers show it before any search. */
  common?: true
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
  /**
   * How fast a model uses up this plan, compared with what its API price suggests, by model
   * ID. Only from published limits: 0.25 means that the plan includes four times more of it.
   */
  rates?: Record<string, number>
  /** Models whose effort cannot be set through this offer. */
  fixedEffort?: string[]
  /** Data policies that differ from the access, by model ID. For information only. */
  modelNotes?: Record<string, string>
  /** What the account must allow before a model answers, by model ID, when it is off by default. */
  modelConditions?: Record<string, string>
  /** How work can go on at the user's expense once the plan runs out, and where to check it. */
  overflow?: string
  notes?: string[]
  confidence?: Confidence
  sources: string[]
}

/** Sizes of one plan: same models and ways in, one quota each. */
function sizes(
  plan: string,
  shared: Omit<Offer, 'id' | 'label' | 'kind' | 'price' | 'capacity'>,
  tiers: [id: string, tier: string, price: string, capacity: number, own?: Partial<Offer>][],
): Offer[] {
  return tiers.map(([id, tier, price, capacity, own]) => ({
    ...shared, id, label: `${plan} ${tier}`, tier, kind: 'subscription', price, capacity, ...own,
  }))
}

/** A provider that OpenCode connects to with a key, without an agent of its own. */
const openCode = (provider: string, aliases?: Record<string, string>): Reach => ({
  opencode: { provider, ...(aliases ? { aliases } : {}) },
})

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
  'grok-4.7',
  'kimi-k3.1-pro',
  'mai-code-2',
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
const MISTRAL_PREVIEW = {
  'mistral-5-flash': 'Mistral 5 Flash is a public preview: Mistral may train on its data, even after an opt-out.',
  'mistral-5-nano': 'Mistral 5 Nano is a public preview: Mistral may train on its data, even after an opt-out.',
}
const MISTRAL_TERMS = 'https://legal.mistral.ai/terms/commercial-terms-of-service'
const VIBE = ['mistral-5-flash', 'mistral-5-nano', 'mistral-large-4-0']
const VIBE_PLANS = ['https://mistral.ai/pricing/', 'https://mistral.ai/news/mistral-5/', 'https://docs.mistral.ai/llms/vibe/llms-full.txt', MISTRAL_TERMS]

/** The usual case, which the app already explains. Any other note says what to do. */
export const OPT_OUT = 'May be used for training unless you opt out in the provider settings.'
const API_NO_TRAINING = 'API inputs are not used for training by default.'
const LOCAL = 'Nothing leaves your machine.'
const UNKNOWN = 'No clear training policy found, so it is never cleared for sensitive data.'
const SEAT_NO_TRAINING = 'Business data is not used for training by default.'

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

export interface OfferGroup {
  id: string
  label: string
  /**
   * Resells models from several labs through its own servers, which can all fail at once.
   * Not set for GitHub Copilot: an account holds one plan, so there is no second quota to avoid.
   */
  gateway?: true
  /** The day someone last read the pages in `sources`. A test refuses one that the catalog date outruns. */
  checked: string
  accesses: Offer[]
}

const GLM = ['glm-5.4', 'glm-5.3', 'glm-5.3-flash']
const KIMI = ['kimi-k3.1-pro', 'kimi-k3.2-flash']
const MINIMAX = ['minimax-m4', 'minimax-m3.1-flash']
const MINIMAX_IDS = { 'minimax-m4': 'MiniMax-M4', 'minimax-m3.1-flash': 'MiniMax-M3.1-Flash' }
const MIMO = ['mimo-v2.6-pro', 'mimo-v2.6-flash']
const SUBQ_PLANS = ['https://docs.subq.ai/markdown/using-the-api/plans.md', 'https://docs.subq.ai/markdown/using-the-api/models.md', 'https://docs.subq.ai/markdown/using-the-api/data-retention.md']
const ZEN_MODELS = 'https://opencode.ai/docs/console/models/'

/**
 * OpenCode Go publishes a monthly limit per model, in USD at API prices: $15 for most, more
 * for these. A rate is $15 divided by that limit.
 */
const GO_RATES = {
  'minimax-m3.1-flash': 0.75,
  'kimi-k3.1-pro': 0.25, 'glm-5.3-flash': 0.25, 'mimo-v2.6-flash': 0.25, 'subq-savant-1.5': 0.25, 'muse-ember-1.1': 0.25,
  'deepseek-flash': 0.15, 'hy4.1-flash': 0.15,
  'glm-5.3': 0.075,
}
/** Same rule on Go Plus, where most models stop at $60. */
const GO_PLUS_RATES = {
  ...GO_RATES,
  'kimi-k3.1-pro': 0.5, 'mimo-v2.6-flash': 0.5, 'glm-5.3-flash': 0.33, 'deepseek-flash': 0.3, 'hy4.1-flash': 0.3, 'glm-5.3': 0.15,
}
const GO: Omit<Offer, 'id' | 'label' | 'kind' | 'price' | 'capacity'> = {
  reach: openCode('opencode-go'),
  training: 'no', trainingNote: 'OpenCode blocks the hosts that train on your data by default.',
  models: [
    ...GLM, ...KIMI, ...MINIMAX, 'qwen4-max', 'grok-4.7', 'gemini-4-carbon', 'claude-haiku-5-5', 'gpt-6-luna', 'muse-ember-1.1',
    'step-5', 'subq-savant-1.5', 'hy4', 'hy4.1-flash', ...MIMO, 'deepseek-flash',
  ],
  // Go still lists Gemini 4 Argon. Google retired it and answers that ID with Carbon, at the same price.
  nativeIds: { 'hy4.1-flash': 'hy4-flash', 'deepseek-flash': 'deepseek-v4.1-flash', 'gemini-4-carbon': 'gemini-4-argon' },
  fixedEffort: MIMO,
  modelConditions: { 'deepseek-flash': 'It only answers when the workspace allows the "Global" region, in the privacy settings. By default, only Europe and the United States are allowed.' },
  overflow: 'With "Use balance" on, work continues on your paid balance once a limit is reached. It is off by default. Check it on the Go page of the OpenCode console.',
  sources: ['https://opencode.ai/docs/console/go/', ZEN_MODELS, 'https://ai.google.dev/gemini-api/docs/deprecations'],
  notes: [
    'Each model has its own monthly limit. A fifth of it can be used in 5 hours, and half in a week.',
    'Gemini 4 Carbon is listed there as `gemini-4-argon`: Google redirects that older ID to Carbon since December 15, 2026.',
  ],
}

/** Turns published monthly limits per model, in USD at API prices, into rates of the limit most models get. */
const perModel = (usual: number, limits: Record<string, string[]>) =>
  Object.fromEntries(Object.entries(limits).flatMap(([usd, ids]) => ids.map((id) => [id, usual / Number(usd)])))

const same = (...ids: string[]) => Object.fromEntries(ids.map((id) => [id, id]))
/** Current models only: on a gateway, an older one costs the same. */
const ZEN_IDS: Record<string, string> = {
  ...same('claude-fable-5-2', 'claude-opus-5-6', 'claude-sonnet-5-6', 'claude-haiku-5-5', 'gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6-luna'),
  ...same(...GEMINI_ALL, 'grok-4.7', 'muse-wonder-1.0', 'muse-ember-1.1', 'glm-5.3', 'glm-5.3-flash'),
  ...same('kimi-k3.1-pro', 'minimax-m3.1-flash', 'hy4', 'subq-savant-1.5'),
  'mistral-large-4-0': 'mistral-large-4',
  'deepseek-flash': 'deepseek-v4.1-flash',
  'ergo-1.0': 'amazon-ergo-1.0',
}
const prefixed = (prefix: string, ...ids: string[]) => Object.fromEntries(ids.map((id) => [id, `${prefix}/${id}`]))
/** Gateways write Claude versions with a dot. */
const CLAUDE_GATEWAY = {
  'claude-fable-5-2': 'anthropic/claude-fable-5.2', 'claude-opus-5-6': 'anthropic/claude-opus-5.6',
  'claude-sonnet-5-6': 'anthropic/claude-sonnet-5.6', 'claude-haiku-5-5': 'anthropic/claude-haiku-5.5',
}
/** Kilo and NanoGPT name models the same way. */
const OPENROUTER_IDS: Record<string, string> = {
  ...CLAUDE_GATEWAY,
  ...prefixed('openai', ...GPT_ALL),
  ...prefixed('google', ...GEMINI_ALL),
  ...prefixed('mistralai', 'mistral-5-flash', 'mistral-5-nano', 'mistral-large-4-0'),
  'deepseek-flash': 'deepseek/deepseek-v4.1-flash-1214',
  ...prefixed('z-ai', ...GLM),
  ...prefixed('moonshotai', ...KIMI),
  ...prefixed('minimax', ...MINIMAX),
  ...prefixed('qwen', 'qwen4-max'),
  ...prefixed('x-ai', 'grok-4.7'),
  ...prefixed('meta', 'muse-ember-1.1'),
  ...prefixed('xiaomi', ...MIMO),
  ...prefixed('stepfun', 'step-5'),
  ...prefixed('tencent', 'hy4', 'hy4.1-flash'),
  ...prefixed('subquadratic', 'subq-savant-1.5'),
  ...prefixed('amazon', 'ergo-1.0'),
}
/** Mistral Large 4 is missing: this gateway only turns its reasoning on or off. */
const VERCEL_IDS: Record<string, string> = {
  ...CLAUDE_GATEWAY,
  ...prefixed('openai', ...GPT_ALL),
  ...prefixed('google', ...GEMINI_ALL),
  ...prefixed('mistral', 'mistral-5-flash', 'mistral-5-nano'),
  'deepseek-flash': 'deepseek/deepseek-v4.1-flash',
  ...prefixed('zai', ...GLM),
  ...prefixed('moonshotai', ...KIMI),
  ...prefixed('minimax', ...MINIMAX),
  ...prefixed('alibaba', 'qwen4-max'),
  ...prefixed('spacexai', 'grok-4.7'),
  ...prefixed('meta', 'muse-wonder-1.0', 'muse-ember-1.1'),
  ...prefixed('xiaomi', ...MIMO),
  ...prefixed('stepfun', 'step-5'),
  ...prefixed('tencent', 'hy4', 'hy4.1-flash'),
  ...prefixed('subquadratic', 'subq-savant-1.5'),
  ...prefixed('amazon', 'ergo-1.0'),
}
/** What the subscription includes, from the public list of its API. */
const NANOGPT = [
  ...GLM, 'kimi-k3.2-flash', ...MINIMAX, 'muse-ember-1.1', 'hy4', 'hy4.1-flash', ...MIMO, 'ergo-1.0', 'deepseek-flash', 'mistral-5-flash', 'mistral-5-nano',
]
const DROID = [
  'claude-fable-5-2', 'claude-opus-5-6', 'claude-sonnet-5-6', 'claude-haiku-5-5', ...GPT_ALL, ...GEMINI_ALL, 'grok-4.7',
  'mistral-5-flash', 'mistral-5-nano', 'mistral-large-4-0', 'glm-5.4', 'glm-5.3-flash', 'kimi-k3.1-pro', 'minimax-m3.1-flash', 'ergo-1.0', 'deepseek-flash',
]
const AMP_IDS: Record<string, string> = {
  ...prefixed('anthropic', 'claude-fable-5-2', 'claude-opus-5-6', 'claude-sonnet-5-6', 'claude-haiku-5-5'),
  ...prefixed('openai', ...GPT_ALL),
  ...prefixed('google', ...GEMINI_ALL),
  'deepseek-flash': 'deepseek/deepseek-v4.1-flash-1214',
  ...prefixed('moonshotai', ...KIMI),
  ...prefixed('xai', 'grok-4.7'),
  ...prefixed('zhipuai', ...GLM),
  ...prefixed('amazon', 'ergo-1.0'),
}
/** Anything that costs at least $5 per 1M input tokens or $15 per 1M output tokens. */
const DEVPASS_PREMIUM = ['claude-fable-5-2', 'claude-opus-5-6', 'gpt-6.3-astra', 'gemini-4-carbon', 'gemini-4-neon', 'muse-wonder-1.0']
/** Mistral Large 4 is missing: this gateway lists no effort for it. */
const DEVPASS = [
  'claude-sonnet-5-6', 'claude-haiku-5-5', 'gpt-6.2-sol', 'gpt-6.1-terra', 'gpt-6-luna', 'gemini-helium', 'gemini-4-hydrogen', ...DEVPASS_PREMIUM,
  'mistral-5-flash', 'mistral-5-nano', 'deepseek-flash', ...GLM, ...KIMI, ...MINIMAX, 'qwen4-max', 'grok-4.7', 'muse-ember-1.1', ...MIMO, 'step-5',
  'hy4', 'hy4.1-flash', 'ergo-1.0', 'ling-3.3-flash',
]
const devpassRates = (premium: number) => Object.fromEntries(DEVPASS_PREMIUM.map((id) => [id, premium]))

/** Mistral Large 4 is missing: it has one effort level there, half its context, and twice its price. */
const COMMAND_IDS: Record<string, string> = {
  ...same('claude-fable-5-2', 'claude-opus-5-6', 'claude-sonnet-5-6', 'claude-haiku-5-5', ...GPT_ALL),
  ...prefixed('google', 'gemini-4-carbon', 'gemini-4-neon', 'gemini-helium'),
  ...prefixed('mistral', 'mistral-5-flash', 'mistral-5-nano'),
  'deepseek-flash': 'deepseek/deepseek-v4.1-flash',
  'glm-5.4': 'zai-org/GLM-5.4', 'glm-5.3': 'zai-org/GLM-5.3', 'glm-5.3-flash': 'z-ai/glm-5.3-flash',
  'kimi-k3.1-pro': 'moonshotai/Kimi-K3.1-Pro', 'kimi-k3.2-flash': 'moonshotai/Kimi-K3.2-Flash',
  ...prefixed('minimax', ...MINIMAX),
  'qwen4-max': 'Qwen/Qwen4-Max',
  ...prefixed('xai', 'grok-4.7'),
  ...prefixed('meta', 'muse-wonder-1.0', 'muse-ember-1.1'),
  ...prefixed('xiaomi', ...MIMO),
  'step-5': 'stepfun/Step-5',
  ...prefixed('tencent', 'hy4', 'hy4.1-flash'),
  ...prefixed('subquadratic', 'subq-savant-1.5'),
  ...prefixed('amazon', 'ergo-1.0'),
}
const COMMAND_GOAT = [
  'deepseek-flash', 'glm-5.3', 'glm-5.3-flash', ...KIMI, ...MINIMAX, 'qwen4-max', 'gpt-6-luna', 'mistral-5-flash', 'mistral-5-nano',
  'muse-ember-1.1', ...MIMO, 'hy4', 'hy4.1-flash', 'subq-savant-1.5', 'ergo-1.0',
  'glm-5.4', 'grok-4.7', 'step-5', 'gemini-helium', 'claude-sonnet-5-6', 'claude-haiku-5-5',
]
const COMMAND_PRO = [...COMMAND_GOAT, 'gpt-6.2-sol', 'gpt-6.1-terra', 'gemini-4-carbon', 'gemini-4-neon']
const COMMAND_MAX = [...COMMAND_PRO, 'claude-fable-5-2', 'claude-opus-5-6', 'gpt-6.3-astra', 'muse-wonder-1.0']
/** The models that launched with a smaller limit on GOAT and Pro. */
const COMMAND_NEW = ['glm-5.4', 'kimi-k3.2-flash', 'qwen4-max', 'hy4.1-flash', 'mistral-5-flash', 'mistral-5-nano', 'gemini-helium']
const COMMAND_MAX_RATES = perModel(150, {
  100: ['claude-fable-5-2', 'claude-opus-5-6', 'gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6.1-terra', 'gemini-4-neon', 'muse-wonder-1.0'],
})
const COMMAND_DOCS = 'https://commandcode.ai/docs'

/** Offers grouped by who sells them, in the order of the picker. */
export const OFFERS: OfferGroup[] = [
  {
    id: 'anthropic',
    label: 'Anthropic',
    checked: '2027-01-01',
    accesses: [
      {
        id: 'claude-pro', label: 'Claude Pro', kind: 'subscription', common: true, price: '$20/month',
        reach: CLAUDE_PLAN,
        capacity: 600, training: 'opt-out', trainingNote: OPT_OUT, models: CLAUDE_CORE, sources: CLAUDE_PLANS,
        notes: ['Fable 5.2 is not included. It needs paid usage credits on this plan.'],
      },
      {
        id: 'claude-max', label: 'Claude Max', kind: 'subscription', common: true, price: '$100/month',
        reach: CLAUDE_PLAN,
        capacity: 3000, training: 'opt-out', trainingNote: OPT_OUT, models: CLAUDE_ALL, sources: CLAUDE_PLANS,
        notes: ['Fable 5.2 can use at most half of the weekly limits.'],
      },
      {
        id: 'claude-ultra', label: 'Claude Ultra', kind: 'subscription', common: true, price: '$200/month',
        reach: CLAUDE_PLAN,
        capacity: 6000, training: 'opt-out', trainingNote: OPT_OUT, models: CLAUDE_ALL, sources: CLAUDE_PLANS,
        notes: ['Ten times the weekly usage of Claude Pro. Fable 5.2 can use at most half of the weekly limits.'],
      },
      {
        id: 'claude-team', label: 'Claude Team Standard', tier: 'Team Standard', kind: 'subscription', price: '$25/seat/month',
        reach: CLAUDE_PLAN,
        capacity: 600, training: 'no', trainingNote: SEAT_NO_TRAINING, models: CLAUDE_CORE, sources: CLAUDE_PLANS,
        notes: ['$20 per seat and month with annual billing. Fable 5.2 needs paid usage credits.'],
      },
      {
        id: 'claude-team-premium', label: 'Claude Team Premium', tier: 'Team Premium', kind: 'subscription', price: '$125/seat/month',
        reach: CLAUDE_PLAN,
        capacity: 3000, training: 'no', trainingNote: SEAT_NO_TRAINING, models: CLAUDE_ALL, sources: CLAUDE_PLANS,
        notes: ['$100 per seat and month with annual billing. Five times the usage of a Standard seat.'],
      },
      {
        id: 'anthropic-api', label: 'Anthropic API', kind: 'api', common: true, price: 'pay per use',
        reach: { tool: 'claude', opencode: { provider: 'anthropic' } },
        capacity: null, training: 'no', trainingNote: API_NO_TRAINING, models: CLAUDE_ALL,
        sources: ['https://platform.claude.com/docs/en/about-claude/models/overview'],
      },
    ],
  },
  {
    id: 'openai',
    label: 'OpenAI',
    checked: '2027-01-01',
    accesses: [
      {
        id: 'chatgpt-plus', label: 'ChatGPT Plus', kind: 'subscription', common: true, price: '$20/month',
        reach: CHATGPT_PLAN,
        capacity: 600, training: 'opt-out', trainingNote: OPT_OUT, models: GPT_ALL, drains: CHATGPT_DRAINS, sources: CHATGPT_PLANS,
      },
      {
        id: 'chatgpt-pro', label: 'ChatGPT Pro', kind: 'subscription', common: true, price: 'from $100/month',
        reach: CHATGPT_PLAN,
        capacity: 3000, training: 'opt-out', trainingNote: OPT_OUT, models: GPT_ALL, drains: CHATGPT_DRAINS,
        sources: [...CHATGPT_PLANS, 'https://help.openai.com/en/articles/9793128'],
        notes: ['Counted at its $100 size. OpenAI sells larger ones but does not publish how much more they include.'],
      },
      {
        id: 'chatgpt-business', label: 'ChatGPT Business', kind: 'subscription', price: '€21/seat/month',
        reach: CHATGPT_PLAN,
        capacity: 600, training: 'no', trainingNote: SEAT_NO_TRAINING, models: GPT_ALL, drains: CHATGPT_DRAINS, confidence: 'medium',
        sources: [...CHATGPT_PLANS, 'https://chatgpt.com/business/'],
        notes: ['Standard seat, billed annually. The price comes from the French page: no US price was found. Same published limits as ChatGPT Plus.'],
      },
      {
        id: 'openai-api', label: 'OpenAI API', kind: 'api', common: true, price: 'pay per use',
        reach: { tool: 'codex', opencode: { provider: 'openai' } },
        capacity: null, training: 'no', trainingNote: API_NO_TRAINING, models: GPT_ALL,
        sources: ['https://developers.openai.com/api/docs/pricing'],
      },
    ],
  },
  {
    id: 'google',
    label: 'Google',
    checked: '2027-01-01',
    accesses: [
      {
        id: 'google-ai-pro', label: 'Google AI Pro', kind: 'subscription', common: true, price: '$19.99/month',
        reach: { tool: 'antigravity' },
        capacity: 600, training: 'opt-out', trainingNote: 'Opt out with the telemetry toggle in Antigravity.',
        models: GOOGLE_PAID, confidence: 'medium', sources: GOOGLE_PLANS,
        ...googleQuotas('google-ai-pro', 'Google AI Pro'),
        notes: [GOOGLE_CLAUDE_NOTE, 'Standard trials include only Gemini Helium and Gemini Hydrogen. Trials bundled with an eligible device add Neon and Carbon.'],
      },
      {
        id: 'google-ai-ultra', label: 'Google AI Ultra', kind: 'subscription', common: true,
        reach: { tool: 'antigravity' },
        price: '$99.99/month', capacity: 3000, training: 'opt-out',
        trainingNote: 'Opt out with the telemetry toggle in Antigravity.',
        models: GOOGLE_PAID, confidence: 'medium', sources: GOOGLE_PLANS,
        ...googleQuotas('google-ai-ultra', 'Google AI Ultra'), notes: [GOOGLE_CLAUDE_NOTE],
      },
      {
        id: 'google-ai-ultra-20x', label: 'Google AI Ultra 20x', tier: 'Ultra 20x', kind: 'subscription', common: true,
        reach: { tool: 'antigravity' },
        price: '$199.99/month', capacity: 12_000, training: 'opt-out',
        trainingNote: 'Opt out with the telemetry toggle in Antigravity.',
        models: GOOGLE_PAID, confidence: 'medium',
        sources: [...GOOGLE_PLANS, 'https://blog.google/products-and-platforms/products/google-one/google-ai-subscriptions'],
        ...googleQuotas('google-ai-ultra-20x', 'Google AI Ultra 20x'),
        notes: [GOOGLE_CLAUDE_NOTE, 'Twenty times the Antigravity usage of Google AI Pro, for twice the price of the first Ultra size.'],
      },
      {
        id: 'antigravity-free', label: 'Antigravity Free', kind: 'free', common: true, price: 'free',
        reach: { tool: 'antigravity' },
        capacity: 100, training: 'opt-out', trainingNote: 'Opt out with the telemetry toggle in Antigravity.',
        models: GEMINI_FREE, sources: GOOGLE_PLANS,
      },
      {
        id: 'gemini-api', label: 'Gemini API', kind: 'api', common: true, price: 'pay per use',
        reach: { opencode: { provider: 'google' } },
        capacity: null, training: 'no', trainingNote: API_NO_TRAINING, models: GEMINI_ALL, sources: GOOGLE_API,
      },
      {
        id: 'gemini-api-free', label: 'Gemini API free tier', kind: 'free', common: true, price: 'free',
        reach: { opencode: { provider: 'google' } },
        capacity: 100, training: 'yes', trainingNote: 'Free-tier content is used to improve Google products.',
        models: GEMINI_FREE, sources: GOOGLE_API,
      },
    ],
  },
  {
    id: 'github',
    label: 'GitHub Copilot',
    checked: '2027-01-01',
    accesses: [
      {
        id: 'copilot-pro', label: 'GitHub Copilot Pro', kind: 'subscription', common: true, price: '$10/month',
        reach: COPILOT,
        capacity: 300, training: 'opt-out', trainingNote: OPT_OUT, models: COPILOT_PRO, nativeIds: COPILOT_IDS, sources: COPILOT_PLANS,
      },
      {
        id: 'copilot-pro-plus', label: 'GitHub Copilot Pro+', kind: 'subscription', common: true,
        reach: COPILOT,
        price: '$39/month', capacity: 1400, training: 'opt-out', trainingNote: OPT_OUT, models: COPILOT_PRO_PLUS,
        nativeIds: COPILOT_IDS, sources: COPILOT_PLANS,
      },
      {
        id: 'copilot-max', label: 'GitHub Copilot Max', kind: 'subscription', common: true,
        reach: COPILOT,
        price: '$100/month', capacity: 4000, training: 'opt-out', trainingNote: OPT_OUT, models: COPILOT_PRO_PLUS,
        nativeIds: COPILOT_IDS, sources: COPILOT_PLANS,
      },
      {
        id: 'copilot-business', label: 'GitHub Copilot Business', kind: 'subscription',
        reach: COPILOT,
        price: '$19/seat/month', capacity: 380, training: 'no', trainingNote: SEAT_NO_TRAINING, models: COPILOT_PRO_PLUS,
        nativeIds: COPILOT_IDS, sources: COPILOT_PLANS,
        notes: ['An administrator can turn models off.'],
      },
    ],
  },
  {
    id: 'mistral',
    label: 'Mistral',
    checked: '2027-01-01',
    accesses: [
      {
        id: 'mistral-vibe-pro', label: 'Mistral Vibe Pro', kind: 'subscription', common: true,
        reach: { tool: 'vibe' },
        price: '$14.99/month', capacity: 450, training: 'opt-out', trainingNote: OPT_OUT,
        models: VIBE, modelNotes: MISTRAL_PREVIEW, confidence: 'medium', sources: VIBE_PLANS,
        notes: ['The Vibe CLI does not include Mistral Medium 3.5 on Free or Pro plans.'],
      },
      {
        id: 'mistral-vibe-max', label: 'Mistral Vibe Max', kind: 'subscription',
        reach: { tool: 'vibe' },
        price: '$74.99/month', capacity: 2250, training: 'opt-out', trainingNote: OPT_OUT,
        models: VIBE, modelNotes: MISTRAL_PREVIEW, confidence: 'medium', sources: VIBE_PLANS,
        notes: ['Five times the usage of Mistral Vibe Pro.'],
      },
      {
        id: 'mistral-api', label: 'Mistral API', kind: 'api', common: true, price: 'pay per use',
        reach: { opencode: { provider: 'mistral', aliases: { 'mistral-large-4-0': 'mistral-large-4' } } },
        capacity: null, training: 'no', trainingNote: API_NO_TRAINING,
        models: [...VIBE, 'mistral-medium-latest'], modelNotes: MISTRAL_PREVIEW,
        sources: ['https://docs.mistral.ai/models', MISTRAL_TERMS],
      },
    ],
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    checked: '2027-01-01',
    accesses: [
      {
        id: 'deepseek-api', label: 'DeepSeek API', kind: 'api', common: true, price: 'pay per use',
        reach: { opencode: { provider: 'deepseek' } },
        capacity: null, training: 'unknown', trainingNote: UNKNOWN,
        models: ['deepseek-flash'], sources: ['https://api-docs.deepseek.com/quick_start/pricing'],
      },
    ],
  },
  {
    id: 'opencode',
    label: 'OpenCode',
    checked: '2027-01-01',
    gateway: true,
    accesses: [
      {
        id: 'opencode-free', label: 'OpenCode Free', kind: 'free', common: true, price: 'free, limited time',
        reach: { opencode: { provider: 'opencode', connect: 'OpenCode Zen connected.' } },
        capacity: 100, training: 'no', trainingNote: 'OpenCode Zen states that these models do not train on your data.',
        models: ['deepseek-flash', 'hy4.1-flash'],
        nativeIds: { 'deepseek-flash': 'deepseek-v4.1-flash-free', 'hy4.1-flash': 'hy4-flash-free' },
        sources: ['https://opencode.ai/docs/zen/', ZEN_MODELS],
        notes: ['Only available through OpenCode.', 'Muse Ember 1.1 is free too, but only in regions that OpenCode does not list, so no plan relies on it.', 'The list changes often, and most other free models do train on your data.'],
      },
      ...sizes('OpenCode', GO, [
        ['opencode-go', 'Go', '$10/month', 300, { common: true, rates: GO_RATES }],
        ['opencode-go-plus', 'Go Plus', '$40/month', 1200, { common: true, rates: GO_PLUS_RATES }],
      ]),
      {
        id: 'opencode-zen', label: 'OpenCode Zen', kind: 'api', price: 'pay per use',
        reach: openCode('opencode'),
        capacity: null, training: 'no', trainingNote: 'OpenCode Zen states that these models do not train on your data.',
        models: Object.keys(ZEN_IDS), nativeIds: ZEN_IDS, sources: [ZEN_MODELS, 'https://opencode.ai/docs/zen/'],
        notes: ['List prices, plus 4.6% and $0.31 when you buy credits.'],
      },
    ],
  },
  {
    id: 'zai',
    label: 'Z.ai',
    checked: '2027-01-01',
    accesses: [
      ...sizes('GLM Coding', {
        reach: openCode('zai-coding-plan'), training: 'no', trainingNote: 'Z.ai states that it does not train on this content, except to handle abuse and faults.',
        models: GLM,
        // Published credits per model. GLM-5.3 costs as much as GLM-5.4 on the API, but more credits here.
        rates: { 'glm-5.3': 1.5, 'glm-5.3-flash': 4.6 },
        sources: ['https://z.ai/subscribe', 'https://docs.z.ai/devpack/overview', 'https://docs.z.ai/legal-agreement/privacy-policy'],
      }, [
        ['glm-coding-lite', 'Lite', '$18/month', 540],
        ['glm-coding-pro', 'Pro', '$80/month', 3240],
        ['glm-coding-max', 'Max', '$168/month', 7560],
      ]),
      {
        id: 'zai-api', label: 'Z.ai API', kind: 'api', price: 'pay per use', reach: openCode('zai'),
        capacity: null, training: 'no', trainingNote: 'Z.ai states that it does not train on this content, except to handle abuse and faults.',
        models: GLM, sources: ['https://docs.z.ai/guides/overview/pricing', 'https://docs.z.ai/legal-agreement/privacy-policy'],
      },
    ],
  },
  {
    id: 'moonshot',
    label: 'Moonshot AI',
    checked: '2027-01-01',
    accesses: [
      ...sizes('Kimi', {
        reach: openCode('kimi-code-plan-global'), training: 'opt-out', trainingNote: 'May be used for training unless you ask Kimi support to stop it.',
        overflow: 'With "Extra Usage" on, work continues on a paid balance once a limit is reached, and nothing caps it unless you set a monthly cap. Check both on the Kimi subscription page.',
        models: KIMI, nativeIds: { 'kimi-k3.1-pro': 'k3.1-pro', 'kimi-k3.2-flash': 'k3.2-flash' },
        sources: ['https://www.kimi.com/membership/pricing', 'https://www.kimi.com/code/docs/en/kimi-code/models.html', 'https://www.kimi.com/code/docs/en/kimi-code/membership.html', 'https://www.kimi.com/user/agreement/userPrivacy?version=v2'],
      }, [
        ['kimi-plus', 'Plus', '$19/month', 570, { notes: ['Kimi K3.1 Pro has a shorter context on this size. The full 1M starts with Pro.'] }],
        ['kimi-pro', 'Pro', '$39/month', 1140],
        ['kimi-max', 'Max', '$99/month', 2850],
        ['kimi-ultra', 'Ultra', '$199/month', 5700],
      ]),
      {
        id: 'moonshot-api', label: 'Moonshot API', kind: 'api', price: 'pay per use', reach: openCode('moonshotai'),
        capacity: null, training: 'unknown', trainingNote: UNKNOWN, models: KIMI, sources: ['https://platform.kimi.ai/docs/pricing'],
      },
    ],
  },
  {
    id: 'minimax',
    label: 'MiniMax',
    checked: '2027-01-01',
    accesses: [
      ...sizes('MiniMax M Plan', {
        reach: openCode('minimax-coding-plan'), training: 'unknown', trainingNote: UNKNOWN,
        overflow: 'Credits that you bought are spent by default once a limit is reached. Check automatic Credit usage in the MiniMax settings.',
        models: [...MINIMAX, 'deepseek-flash'], nativeIds: { ...MINIMAX_IDS, 'deepseek-flash': 'DeepSeek-Flash' },
        sources: ['https://platform.minimax.io/docs/m-plan/monthly-offer', 'https://platform.minimax.io/docs/m-plan/faq'],
      }, [
        ['minimax-go', 'Go', '$22/month', 660],
        ['minimax-explore', 'Explore', '$55/month', 1980],
        ['minimax-build', 'Build', '$132/month', 4950],
        ['minimax-scale', 'Scale', '$200/month', 7590, { confidence: 'low', notes: ['MiniMax publishes what this size includes, 11.5 times Go. Its price comes from third-party trackers only.'] }],
      ]),
      {
        id: 'minimax-api', label: 'MiniMax API', kind: 'api', price: 'pay per use', reach: openCode('minimax'),
        capacity: null, training: 'unknown', trainingNote: UNKNOWN, models: MINIMAX, nativeIds: MINIMAX_IDS,
        sources: ['https://platform.minimax.io/docs/pricing/overview', 'https://platform.minimax.io/docs/guides/models-intro'],
        notes: ['The US endpoint keeps no data, at 1.5 times the price.'],
      },
    ],
  },
  {
    id: 'alibaba',
    label: 'Alibaba Cloud',
    checked: '2027-01-01',
    accesses: [
      {
        id: 'alibaba-api', label: 'Alibaba Cloud API', kind: 'api', price: 'pay per use', reach: openCode('alibaba'),
        capacity: null, training: 'unknown', trainingNote: UNKNOWN, models: ['qwen4-max'],
        sources: ['https://www.alibabacloud.com/help/en/model-studio/model-pricing'],
      },
    ],
  },
  {
    id: 'xai',
    label: 'SpaceXSI (xAI)',
    checked: '2027-01-01',
    accesses: [
      ...sizes('X Subscription', {
        reach: { tool: 'grok' }, training: 'unknown',
        trainingNote: 'The promise not to train covers the API only. Grok has an "Improve the model" setting, but no page says whether it applies to Grok Build.',
        overflow: 'Prepaid credit is spent once a limit is reached, and Auto Top-up can buy more. Check Auto Top-up and the monthly cap in the Grok dashboard.',
        models: ['grok-4.7'],
        sources: ['https://grok.com/pricing', 'https://docs.grok.com/x-subscription/pricing', 'https://docs.grok.com/x-subscription/extra-usage.md', 'https://docs.grok.com/build/cli/reference'],
        notes: ['Models from other labs in Grok Build are billed apart.'],
      }, [
        ['x-plus', 'Plus', '$8/month', 240],
        ['x-premium', 'Premium', '$30/month', 960],
        ['x-super', 'Super', '$100/month', 3600],
        ['x-ultra', 'Ultra', '$200/month', 12_000],
      ]),
      {
        id: 'xai-api', label: 'xAI API', kind: 'api', price: 'pay per use', reach: openCode('xai'),
        capacity: null, training: 'no', trainingNote: API_NO_TRAINING, models: ['grok-4.7'],
        sources: ['https://docs.grok.com/developers/pricing', 'https://docs.grok.com/developers/faq/security'],
      },
    ],
  },
  {
    id: 'meta',
    label: 'Meta',
    checked: '2027-01-01',
    accesses: [
      {
        id: 'meta-api', label: 'Meta Model API', kind: 'api', price: 'pay per use', reach: openCode('meta'),
        capacity: null, training: 'no', trainingNote: API_NO_TRAINING, models: ['muse-wonder-1.0', 'muse-ember-1.1'],
        sources: ['https://dev.meta.ai/docs/pricing-rate-limits'],
      },
    ],
  },
  {
    id: 'xiaomi',
    label: 'Xiaomi',
    checked: '2027-01-01',
    accesses: [
      ...sizes('MiMo Token Plan', {
        reach: openCode('xiaomi-token-plan-sgp'), training: 'unknown', trainingNote: UNKNOWN, models: MIMO, fixedEffort: MIMO,
        sources: ['https://mimo.mi.com/platform/docs/pricing/token-plan'],
        notes: ['For a plan hosted in Europe, the OpenCode provider is `xiaomi-token-plan-ams`.'],
      }, [
        ['mimo-lite', 'Lite', '$6/month', 120],
        ['mimo-standard', 'Standard', '$16/month', 320],
        ['mimo-pro', 'Pro', '$50/month', 1100],
        ['mimo-max', 'Max', '$100/month', 2380],
      ]),
      {
        id: 'xiaomi-api', label: 'Xiaomi MiMo API', kind: 'api', price: 'pay per use', reach: openCode('xiaomi'),
        capacity: null, training: 'unknown', trainingNote: UNKNOWN, models: MIMO, fixedEffort: MIMO,
        sources: ['https://mimo.mi.com/docs/en-US/terms/privacy-policy', 'https://vercel.com/ai-gateway/models'],
      },
    ],
  },
  {
    id: 'stepfun',
    label: 'StepFun',
    checked: '2027-01-01',
    accesses: [
      ...sizes('Step Plan', {
        reach: openCode('stepfun-ai-step-plan'), training: 'unknown', trainingNote: UNKNOWN,
        models: ['step-5', 'deepseek-flash'], nativeIds: { 'deepseek-flash': 'deepseek-v4.1-flash' },
        // DeepSeek can use at most a tenth of the plan.
        rates: { 'deepseek-flash': 10 },
        confidence: 'medium', sources: ['https://platform.stepfun.ai/docs/en/step-plan/overview'],
        notes: ['Credits last half as long at peak hours.'],
      }, [
        ['step-plus', 'Plus', '$13.99/month', 4570],
        ['step-pro', 'Pro', '$29/month', 22_860],
        ['step-max', 'Max', '$59/month', 57_100],
      ]),
      {
        id: 'stepfun-api', label: 'StepFun API', kind: 'api', price: 'pay per use', reach: openCode('stepfun-ai'),
        capacity: null, training: 'unknown', trainingNote: UNKNOWN, models: ['step-5'],
        sources: ['https://platform.stepfun.ai/docs/en/guides/pricing/details'],
      },
    ],
  },
  {
    id: 'subq',
    label: 'SubQ',
    checked: '2027-01-01',
    accesses: [
      ...sizes('SubQ', {
        reach: openCode('subq'), training: 'unknown', trainingNote: 'Data is deleted within 60 days, but no page says whether it trains models.',
        overflow: 'Credits that you bought are spent once a limit is reached. Check the balance and the spend cap on the SubQ billing page.',
        models: ['subq-savant-1.5'], sources: SUBQ_PLANS,
      }, [
        ['subq-scout', 'Scout', '$20/month', 600],
        ['subq-explorer', 'Explorer', '$50/month', 3000],
        ['subq-adventurer', 'Adventurer', '$100/month', 7500],
      ]),
      {
        id: 'subq-api', label: 'SubQ API', kind: 'api', price: 'pay per use', reach: openCode('subq'),
        capacity: null, training: 'unknown', trainingNote: 'Data is deleted within 60 days, but no page says whether it trains models.',
        models: ['subq-savant-1.5'], sources: SUBQ_PLANS,
      },
    ],
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    checked: '2027-01-01',
    gateway: true,
    accesses: [
      {
        id: 'openrouter', label: 'OpenRouter', kind: 'api', price: 'pay per use', reach: openCode('openrouter'),
        capacity: null, training: 'opt-out', trainingNote: 'Some hosts train on your data. Exclude them in the privacy settings of your account.',
        models: Object.keys(OPENROUTER_IDS), nativeIds: OPENROUTER_IDS, fixedEffort: [...MIMO, 'ergo-1.0'],
        sources: ['https://openrouter.ai/pricing', 'https://openrouter.ai/docs/guides/privacy/provider-logging', 'https://openrouter.ai/models'],
        notes: ['List prices, plus 5.5% when you buy credits.'],
      },
    ],
  },
  {
    id: 'vercel',
    label: 'Vercel AI Gateway',
    checked: '2027-01-01',
    gateway: true,
    accesses: [
      ...sizes('Vercel', {
        reach: { opencode: { provider: 'vercel', connect: 'Vercel AI Gateway connected in OpenCode with a key that has "Restrict to Token Pass only" turned on (Advanced Configuration, when you create it).' } },
        training: 'opt-out', trainingNote: 'Token Pass keeps no data and does not train on it, but a standard key moves to other providers once the plan runs out, and they may keep it. Use a key restricted to Token Pass.',
        overflow: 'A standard key moves to paid credits once a limit is reached, without an error. A key with "Restrict to Token Pass only" stops instead. Check which one OpenCode uses.',
        models: ['glm-5.4', 'glm-5.3', 'glm-5.3-flash', 'kimi-k3.1-pro', 'ergo-1.0', 'deepseek-flash'], nativeIds: VERCEL_IDS,
        rates: { 'glm-5.3': 0.25, 'glm-5.4': 0.33, 'deepseek-flash': 0.5 },
        sources: ['https://vercel.com/docs/ai-gateway/token-pass'],
      }, [
        ['vercel-pass', 'Token Pass', '$5/month', 500],
        ['vercel-pass-plus', 'Token Pass Plus', '$20/month', 1000],
      ]),
      {
        id: 'vercel-gateway', label: 'Vercel AI Gateway', kind: 'api', price: 'pay per use', reach: openCode('vercel'),
        capacity: null, training: 'opt-out', trainingNote: 'Some hosts may train on your data. Turn that off in the settings of AI Gateway.',
        models: Object.keys(VERCEL_IDS), nativeIds: VERCEL_IDS,
        sources: ['https://vercel.com/docs/ai-gateway/pricing', 'https://vercel.com/ai-gateway/models'],
      },
    ],
  },
  {
    id: 'llmgateway',
    label: 'LLM Gateway',
    checked: '2027-01-02',
    gateway: true,
    accesses: sizes('DevPass', {
      reach: openCode('llmgateway'), training: 'opt-out', trainingNote: 'Some hosts may train on your data. Turn on "No AI training" in the DevPass settings.',
      overflow: 'With pay-as-you-go overflow on, work continues on paid credits once a limit is reached. It is off by default. Check it on the DevPass Usage page.',
      // It does not list every effort level that Sluice may ask of these three.
      models: DEVPASS, fixedEffort: ['step-5', 'gemini-4-carbon', 'muse-wonder-1.0'],
      nativeIds: { 'deepseek-flash': 'deepseek-v4.1-flash-1214', 'grok-4.7': 'grok-4-7' },
      sources: ['https://devpass.llmgateway.io/', 'https://docs.llmgateway.io/devpass', 'https://docs.llmgateway.io/devpass/pay-as-you-go-overflow', 'https://docs.llmgateway.io/learn/model-categories', 'https://docs.llmgateway.io/guides/opencode', 'https://llmgateway.io/legal/privacy'],
    }, [
      ['devpass-lite', 'Lite', '$29/month', 1160, { rates: devpassRates(2.3), notes: ['Includes $58 of usage at list prices. At most 8% of it in a day, and 10% in a week on models that cost $15 or more per million output tokens.'] }],
      ['devpass-pro', 'Pro', '$79/month', 3160, { rates: devpassRates(1.9), notes: ['Includes $158 of usage at list prices. At most 9% of it in a day, and 12% in a week on models that cost $15 or more per million output tokens.'] }],
      ['devpass-max', 'Max', '$179/month', 7160, { rates: devpassRates(1.6), notes: ['Includes $358 of usage at list prices. At most 10% of it in a day, and 15% in a week on models that cost $15 or more per million output tokens.'] }],
    ]),
  },
  {
    id: 'fireworks',
    label: 'Fireworks',
    checked: '2027-01-02',
    gateway: true,
    accesses: sizes('Fireworks Nexus', {
      reach: { opencode: { provider: 'fireworks-ai', connect: 'Fireworks connected in OpenCode with a Nexus key (`/connect`).' } },
      training: 'no', trainingNote: 'Nexus keeps no data on any plan, and never trains on it.',
      models: ['glm-5.3', 'glm-5.3-flash', 'kimi-k3.1-pro', ...MINIMAX, 'deepseek-flash'],
      nativeIds: {
        'glm-5.3': 'accounts/fireworks/models/glm-5p3', 'glm-5.3-flash': 'accounts/fireworks/models/glm-5p3-flash',
        'kimi-k3.1-pro': 'accounts/fireworks/models/kimi-k3p1-pro', 'minimax-m4': 'accounts/fireworks/models/minimax-m4',
        'minimax-m3.1-flash': 'accounts/fireworks/models/minimax-m3p1-flash', 'deepseek-flash': 'accounts/fireworks/models/deepseek-v4p1-flash-1214',
      },
      confidence: 'medium',
      sources: ['https://docs.fireworks.ai/nexus/plans.md', 'https://docs.fireworks.ai/nexus/open-models.md', 'https://docs.fireworks.ai/nexus/harnesses/opencode.md', 'https://docs.fireworks.ai/nexus/data-security.md'],
      notes: ['Fireworks publishes how the sizes compare (1, 3, 10 and 25), not how much usage Pro includes. A Fireworks platform key does not carry the plan.'],
    }, [
      ['nexus-pro', 'Pro', '$8/month', 240],
      ['nexus-max', 'Max', '$24/month', 720],
      ['nexus-ultra', 'Ultra 10x', '$80/month', 2400],
      ['nexus-ultra-25x', 'Ultra 25x', '$200/month', 6000],
    ]),
  },
  {
    id: 'ollama-cloud',
    label: 'Ollama Cloud',
    checked: '2027-01-01',
    gateway: true,
    accesses: sizes('Ollama Cloud', {
      reach: openCode('ollama-cloud'), training: 'no', trainingNote: 'Ollama keeps no prompt or answer and never trains on them.',
      overflow: 'Credits that you bought are spent once those of the plan run out. Check your balance in the Ollama settings.',
      models: [...GLM, ...KIMI, 'minimax-m3.1-flash', 'hy4', ...MIMO, 'ergo-1.0', 'deepseek-flash'],
      nativeIds: { 'ergo-1.0': 'ergo', 'deepseek-flash': 'deepseek-v4.1-flash' }, fixedEffort: MIMO,
      sources: ['https://ollama.com/pricing', 'https://docs.ollama.com/cloud'],
    }, [
      ['ollama-pro', 'Pro', '$20/month', 1200],
      ['ollama-max', 'Max', '$100/month', 6000],
    ]),
  },
  {
    id: 'kilo',
    label: 'Kilo',
    checked: '2027-01-01',
    gateway: true,
    accesses: sizes('Kilo Pass', {
      reach: openCode('kilo'), training: 'unknown', trainingNote: UNKNOWN,
      overflow: 'The plan and the credits that you buy share one balance, so work continues until all of it is spent. Check that balance in your Kilo account.',
      // Kilo cannot set the effort that Sluice needs for these two.
      models: Object.keys(OPENROUTER_IDS).filter((id) => id !== 'mistral-large-4-0'), nativeIds: OPENROUTER_IDS, fixedEffort: ['ergo-1.0'],
      sources: ['https://kilo.ai/pricing', 'https://kilo.ai/docs/getting-started/kilo-pass'],
      notes: ['Credits at list prices. Bonus credits depend on how long you stay subscribed, so they are not counted.'],
    }, [
      ['kilo-starter', 'Starter', '$19/month', 380],
      ['kilo-pro', 'Pro', '$49/month', 980],
      ['kilo-expert', 'Expert', '$199/month', 3980],
    ]),
  },
  {
    id: 'synthetic',
    label: 'Synthetic',
    checked: '2027-01-01',
    gateway: true,
    accesses: sizes('Synthetic', {
      reach: openCode('synthetic'), training: 'no', trainingNote: 'Synthetic and its partners do not train on prompts or answers.',
      overflow: 'Extra usage is allowed at API prices once a limit is reached. Check the billing settings of your Synthetic account.',
      models: ['glm-5.3', 'glm-5.3-flash', 'kimi-k3.1-pro', 'ergo-1.0', 'deepseek-flash'],
      nativeIds: {
        'glm-5.3': 'hf:zai-org/GLM-5.3', 'glm-5.3-flash': 'hf:zai-org/GLM-5.3-Flash', 'kimi-k3.1-pro': 'hf:moonshotai/Kimi-K3.1-Pro',
        'ergo-1.0': 'hf:Amazon-FMR/Ergo', 'deepseek-flash': 'hf:deepseek-ai/DeepSeek-V4.1-Flash-1214',
      },
      confidence: 'medium', sources: ['https://synthetic.new/pricing', 'https://synthetic.new/policies/privacy'],
      notes: ['These models are limited to a 512K context here.'],
    }, [
      ['synthetic-go', 'Go', '$9/month', 270],
      ['synthetic-standard', 'Standard', '$30/month', 900],
      ['synthetic-big', 'Big', '$90/month', 2700],
      ['synthetic-bigger', 'Bigger', '$300/month', 9000],
    ]),
  },
  {
    id: 'neuralwatt',
    label: 'Neuralwatt',
    checked: '2027-01-02',
    gateway: true,
    accesses: sizes('Neuralwatt', {
      reach: openCode('neuralwatt'), training: 'no', trainingNote: 'Neuralwatt deletes prompts within 24 hours and never trains on them.',
      overflow: 'Usage past the plan is taken from your credits. Check your overage limit in the Neuralwatt dashboard, under Subscription.',
      models: ['glm-5.3', 'glm-5.3-flash', 'kimi-k3.1-pro', 'mimo-v2.6-pro', 'deepseek-flash'], nativeIds: { 'deepseek-flash': 'deepseek-v4.1-flash' }, fixedEffort: MIMO,
      confidence: 'medium', sources: ['https://portal.neuralwatt.com/pricing', 'https://portal.neuralwatt.com/privacy', 'https://docs.neuralwatt.com/billing', 'https://docs.neuralwatt.com/integrations/opencode'],
      notes: ['Billed by energy, not by token. The usage counted here is what Neuralwatt says a typical month is worth at list prices.'],
    }, [
      ['neuralwatt-basic', 'Basic', '$20/month', 1140],
      ['neuralwatt-standard', 'Standard', '$50/month', 3000],
      ['neuralwatt-pro', 'Pro', '$100/month', 6400],
      ['neuralwatt-max', 'Max', '$200/month', 13_740],
    ]),
  },
  {
    id: 'kimchi',
    label: 'Kimchi',
    checked: '2027-01-02',
    gateway: true,
    accesses: sizes('Kimchi', {
      reach: openCode('kimchi'), training: 'unknown', trainingNote: UNKNOWN,
      overflow: 'Usage past the plan is billed per use. Check your balance and limits in the Kimchi settings.',
      models: ['glm-5.3', 'glm-5.3-flash', 'kimi-k3.1-pro', 'minimax-m3.1-flash', 'ergo-1.0', 'deepseek-flash'], nativeIds: { 'deepseek-flash': 'deepseek-v4.1-flash-1214' },
      sources: ['https://kimchi.dev/pricing', 'https://docs.kimchi.dev/docs/model-apis-pricing', 'https://docs.kimchi.dev/docs/opencode.md'],
      notes: ['Includes $25 of usage at list prices. More is billed per use.'],
    }, [['kimchi-coder', 'Coder', '$20/month', 500]]),
  },
  {
    id: 'hyper',
    label: 'Charm Hyper',
    checked: '2027-01-01',
    gateway: true,
    accesses: sizes('Charm Hyper', {
      reach: openCode('hyper'), training: 'unknown', trainingNote: UNKNOWN,
      models: [...GLM, 'kimi-k3.1-pro', 'qwen4-max', 'ergo-1.0', 'deepseek-flash'], nativeIds: { 'deepseek-flash': 'deepseek-v4.1-flash-1214' },
      confidence: 'medium', sources: ['https://hyper.charm.land'],
    }, [
      ['hyper-diet', 'Diet', '$10/month', 780],
      ['hyper-classic', 'Classic', '$20/month', 1080],
      ['hyper-energy', 'Energy', '$50/month', 1740],
      ['hyper-nitro', 'Nitro', '$100/month', 3000],
      ['hyper-animal', 'Animal', '$200/month', 5200],
    ]),
  },
  {
    id: 'nanogpt',
    label: 'NanoGPT',
    checked: '2027-01-01',
    gateway: true,
    accesses: sizes('NanoGPT', {
      reach: openCode('nano-gpt'), training: 'unknown', trainingNote: 'Prompts are not logged by default, but no page says whether the hosts train on them.',
      overflow: 'A key can spend your paid balance once the plan runs out. Check that its billing mode is "Subscription only", in the NanoGPT API keys.',
      models: NANOGPT, nativeIds: OPENROUTER_IDS, confidence: 'medium',
      sources: ['https://nano-gpt.com/subscription', 'https://nano-gpt.com/privacy', 'https://docs.nano-gpt.com/integrations/opencode', 'https://docs.nano-gpt.com/api-reference/miscellaneous/billing-override.md'],
      notes: ['At most 60 million input tokens a week. Models outside this list are billed apart.'],
    }, [['nanogpt-pro', 'Pro', '$12/month', 360]]),
  },
  {
    id: 'kiro',
    label: 'Kiro',
    checked: '2027-01-01',
    accesses: sizes('Kiro', {
      reach: { tool: 'kiro' }, training: 'opt-out', trainingNote: 'May be used to improve the service unless you opt out in the Kiro settings.',
      overflow: 'Add-on credits that you bought are spent once those of the plan run out. Check them in your Kiro account.',
      models: ['claude-opus-5-5', 'claude-sonnet-5-5'], nativeIds: { 'claude-opus-5-5': 'claude-opus-5.5', 'claude-sonnet-5-5': 'claude-sonnet-5.5' },
      // Published credit multipliers: 2.0 for Opus, 1.3 for Sonnet.
      rates: { 'claude-opus-5-5': 0.78 },
      confidence: 'medium',
      sources: ['https://kiro.dev/pricing/', 'https://kiro.dev/docs/models/', 'https://kiro.dev/docs/cli/headless/', 'https://kiro.dev/docs/privacy-and-security/data-protection/', 'https://dev.classmethod.jp/en/articles/kiro-claude-sonnet-5-5-ga-model-list/'],
      notes: ['Kiro also includes newer models, but no public page gives their command-line IDs. Run `kiro-cli chat --list-models` and add the one you want as a custom model.'],
    }, [
      ['kiro-pro', 'Pro', '$20/month', 600],
      ['kiro-pro-plus', 'Pro+', '$40/month', 1200],
      ['kiro-pro-max', 'Pro Max', '$100/month', 3000],
      ['kiro-power', 'Power', '$200/month', 6000],
    ]),
  },
  {
    id: 'commandcode',
    label: 'Command Code',
    checked: '2027-01-02',
    gateway: true,
    accesses: sizes('Command Code', {
      // `CMD_ZDR=1` refuses these hosts, but for one session at a time, and some models then fail or cost more.
      reach: { tool: 'commandcode' }, training: 'unknown', trainingNote: 'Some hosts may keep or train on your data. The exported command does not refuse them, so this access is never cleared for sensitive data.',
      overflow: 'Extra credits are spent once a limit is reached, and auto reload can buy more. Check both in Command Code Studio, under Billing.',
      models: COMMAND_MAX, nativeIds: COMMAND_IDS, fixedEffort: MIMO,
      sources: [`${COMMAND_DOCS}/resources/pricing-limits`, `${COMMAND_DOCS}/reference/cli/models`, `${COMMAND_DOCS}/headless`, `${COMMAND_DOCS}/resources/zdr`, 'https://commandcode.ai/privacy'],
    }, [
      ['command-goat', 'GOAT', '$10/month', 400, {
        models: COMMAND_GOAT,
        rates: perModel(20, { 100: ['deepseek-flash', 'glm-5.3-flash'], 60: ['glm-5.3', 'kimi-k3.1-pro'], 30: ['subq-savant-1.5'], 15: COMMAND_NEW, 10: ['claude-sonnet-5-6'] }),
        notes: ['Each model has its own monthly limit, $20 of usage for most. A fifth of the plan can be used in 5 hours, and half in a week.'],
      }],
      ['command-pro', 'Pro', '$20/month', 600, {
        models: COMMAND_PRO,
        rates: perModel(30, { 110: ['deepseek-flash', 'glm-5.3-flash'], 70: ['glm-5.3', 'kimi-k3.1-pro'], 40: ['subq-savant-1.5'], 25: COMMAND_NEW, 20: ['claude-sonnet-5-6', 'gpt-6.2-sol', 'gpt-6.1-terra', 'gemini-4-neon'] }),
        notes: ['Each model has its own monthly limit, $30 of usage for most. A fifth of the plan can be used in 5 hours, and half in a week.'],
      }],
      ['command-max-10x', 'Max 10x', '$100/month', 3000, { rates: COMMAND_MAX_RATES, notes: ['Includes $150 of usage, and at most $100 of it on premium models.'] }],
      ['command-max-20x', 'Max 20x', '$200/month', 6000, { rates: COMMAND_MAX_RATES, notes: ['Includes $300 of usage, and at most $200 of it on premium models.'] }],
    ]),
  },
  {
    id: 'factory',
    label: 'Factory',
    checked: '2027-01-01',
    gateway: true,
    accesses: sizes('Factory Droid', {
      reach: { tool: 'droid' }, training: 'unknown', trainingNote: UNKNOWN,
      models: DROID, nativeIds: { 'claude-fable-5-2': 'claude-fable-5.2', 'mistral-large-4-0': 'mistral-large-4', 'deepseek-flash': 'deepseek-v4.1-flash-1214' },
      // Its reasoning is only on (high) or off there.
      fixedEffort: ['mistral-large-4-0'],
      overflow: 'With Extra Usage on, prepaid credits are spent once a limit is reached. Check it with `/limits` in Droid.',
      sources: ['https://factory.com/pricing', 'https://docs.factory.com/models', 'https://docs.factory.com/droid-exec/overview', 'https://docs.factory.com/pricing.md'],
    }, [
      ['droid-pro', 'Pro', '$20/month', 600],
      ['droid-plus', 'Plus', '$100/month', 3000],
      ['droid-max', 'Max', '$200/month', 6000],
    ]),
  },
  {
    id: 'amp',
    label: 'Amp',
    checked: '2027-01-01',
    gateway: true,
    accesses: sizes('Amp', {
      reach: { tool: 'amp' }, training: 'no', trainingNote: 'Amp and its providers do not train on your data unless you opt in.',
      overflow: 'Credits that you bought are spent at list price once those of the plan run out. Check your balance in the Amp settings.',
      models: Object.keys(AMP_IDS), nativeIds: AMP_IDS,
      sources: ['https://ampcode.com/pricing', 'https://ampcode.com/models', 'https://ampcode.com/security', 'https://ampcode.com/docs/markdown/cli/execute-mode', 'https://ampcode.com/docs/markdown/pricing'],
    }, [
      ['amp-megawatt', 'Megawatt', '$20/month', 400],
      ['amp-megawatt-50', 'Megawatt 50', '$50/month', 1000],
      ['amp-megawatt-100', 'Megawatt 100', '$100/month', 2000],
      ['amp-gigawatt', 'Gigawatt', '$200/month', 4000],
    ]),
  },
  {
    id: 'local',
    label: 'Local models',
    checked: '2027-01-01',
    accesses: [
      {
        id: 'local-muse-glimmer', label: 'Local Muse Glimmer 1.5 (Ollama)', kind: 'local', common: true,
        reach: OLLAMA,
        price: 'your hardware', capacity: null, pool: 'local', training: 'no', trainingNote: LOCAL,
        models: ['muse-glimmer-1.5:30b'], sources: ['https://ollama.com/library/muse-glimmer-1.5'],
        notes: ['Needs about 19 GB of memory, plus context.'],
      },
      {
        id: 'local-qwen4', label: 'Local Qwen4 (Ollama)', kind: 'local', common: true, price: 'your hardware',
        reach: OLLAMA,
        capacity: null, pool: 'local', training: 'no', trainingNote: LOCAL, models: ['qwen4:35b-a3b'],
        sources: ['https://ollama.com/library/qwen4'], notes: ['Needs about 37 GB of memory, plus context.'],
      },
      {
        id: 'local-qwen3.8', label: 'Local Qwen3.8 (Ollama)', kind: 'local', common: true, price: 'your hardware',
        reach: OLLAMA,
        capacity: null, pool: 'local', training: 'no', trainingNote: LOCAL, models: ['qwen3.8:27b'],
        sources: ['https://ollama.com/library/qwen3.8'], notes: ['Needs about 19 GB of memory, plus context.'],
      },
    ],
  },
]
