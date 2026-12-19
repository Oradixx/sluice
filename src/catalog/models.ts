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
  qwen4: ['https://ollama.com/library/qwen4', 'https://docs.ollama.com/context-length'],
  qwen38: ['https://ollama.com/library/qwen3.8', 'https://docs.ollama.com/context-length'],
  museGlimmer: ['https://ollama.com/library/muse-glimmer-1.5', 'https://docs.ollama.com/context-length'],
  ratings: [
    'https://artificialanalysis.ai/leaderboards/models',
    'https://artificialanalysis.ai/agents/coding-agents',
    'https://arena.ai/leaderboard/code/webdev',
    'https://arena.ai/leaderboard/chat/text/industry-writing-and-literature-and-language',
  ],
}

/**
 * How to rate a model. Buckets use its best published effort, because lower efforts are
 * not measured for every model. The engine usually assigns low to high, where models drop
 * by different amounts, so do not raise a rating that only holds at the maximum. That is
 * why GPT-6.1 Terra and Claude Sonnet 5.5 were not raised for coding or agentic work.
 * - reasoning: Artificial Analysis Intelligence Index (5 from 58, 4 from 48, 3 from 30).
 * - coding: FrontierCode 2.0 and Terminal-Bench 4.1. agentic: Coding Agent Index.
 * - design: Arena WebDev. writing: Arena writing boards.
 * - research: omniscience, long-context and document benchmarks.
 * - speed: provider claims and measured time per task, compared at equal effort.
 * - taskCost: Artificial Analysis cost per task. Token prices mislead: Gemini 4 Carbon has
 *   half the token price of GPT-6.3 Astra, but costs six times more per task at medium.
 * Change a rating only when the sources agree at every measured effort. Where no score
 * exists, the rating is editorial judgment.
 */
const RATINGS_NOTE =
  'Bucketed from public benchmarks where a score exists (Artificial Analysis for reasoning, coding, agentic work and speed; Arena for design and writing). The rest is editorial judgment.'

/** Order: reasoning, coding, agentic, design, writing, research, speed. */
function scores(...r: [Rating, Rating, Rating, Rating, Rating, Rating, Rating]): CapabilityScores {
  const [reasoning, coding, agentic, design, writing, research, speed] = r
  return { reasoning, coding, agentic, design, writing, research, speed }
}

function facts(confidence: Confidence, sources: string[], note?: string): EvidenceRecord {
  return { confidence, asOf: CATALOG_DATE, sources, ...(note ? { note } : {}) }
}

function ratings(confidence: Confidence): EvidenceRecord {
  return { confidence, asOf: CATALOG_DATE, sources: SOURCES.ratings, note: RATINGS_NOTE }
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

export const MODELS: ModelSpec[] = [
  {
    id: 'claude-fable-5-2',
    label: 'Claude Fable 5.2',
    family: 'anthropic',
    contextTokens: 1_000_000,
    efforts: ALL_EFFORTS,
    capabilities: scores(5, 5, 5, 5, 5, 5, 2),
    pricing: { input: 8, output: 40 },
    taskCost: { low: 3.74, medium: 4.61, high: 11.0 },
    evidence: {
      facts: facts('high', SOURCES.anthropic, 'Requires 30-day data retention on the API.'),
      ratings: ratings('medium'),
    },
  },
  {
    id: 'claude-opus-5-5',
    label: 'Claude Opus 5.5',
    family: 'anthropic',
    contextTokens: 1_000_000,
    efforts: ALL_EFFORTS,
    capabilities: scores(4, 5, 5, 5, 5, 4, 3),
    pricing: { input: 4, output: 20 },
    taskCost: { low: 1.16, medium: 2.91, high: 4.17 },
    evidence: { facts: facts('high', SOURCES.anthropic), ratings: ratings('medium') },
  },
  {
    id: 'claude-sonnet-5-5',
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
    capabilities: scores(3, 3, 3, 3, 3, 3, 5),
    pricing: { input: 0.1, output: 0.5, longContext: { aboveTokens: 100_000, input: 0.5, output: 2.5 } },
    taskCost: { low: 0.18, medium: 0.46, high: 0.84 },
    evidence: { facts: facts('high', SOURCES.anthropic), ratings: ratings('medium') },
  },
  openai('gpt-6.3-astra', 'GPT-6.3 Astra', 8, 40, scores(5, 5, 5, 5, 4, 5, 3), [0.41, 1.2, 2.39]),
  openai('gpt-6.2-sol', 'GPT-6.2 Sol', 2, 10, scores(4, 4, 4, 4, 4, 4, 4), [0.22, 0.47, 0.65]),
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
    capabilities: scores(4, 4, 4, 3, 3, 4, 5),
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
    capabilities: scores(4, 3, 4, 3, 3, 4, 4),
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
    capabilities: scores(2, 3, 3, 3, 3, 3, 3),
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
