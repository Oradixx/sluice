import type { PresetSpec, UserSelection } from '../types.ts'

function selection(overrides: Partial<UserSelection>): UserSelection {
  return {
    v: 1,
    goal: 'all-round',
    accessIds: [],
    trainingOptOutIds: [],
    customModels: [],
    harness: 't3-code',
    privacy: 'standard',
    budget: 'balanced',
    pinnedRoutes: {},
    localContextTokens: 65536,
    requireIndependentReview: true,
    maxConcurrentAgents: 3,
    allowPaidFallback: false,
    ...overrides,
  }
}

export const PRESETS: PresetSpec[] = [
  {
    id: 'balanced-team',
    label: 'Balanced team',
    description: 'Three subscriptions, three model families.',
    selection: selection({ accessIds: ['claude-pro', 'chatgpt-plus', 'google-ai-pro'] }),
  },
  {
    id: 'developer-workstation',
    label: 'Developer workstation',
    description: 'Deep implementation with independent code review.',
    selection: selection({ goal: 'coding', accessIds: ['claude-max', 'chatgpt-plus', 'copilot-pro'], harness: 'claude-code' }),
  },
  {
    id: 'design-studio',
    label: 'Design studio',
    description: 'Visual reasoning, UX and frontend execution.',
    selection: selection({ goal: 'design', accessIds: ['claude-max', 'chatgpt-plus', 'google-ai-pro'] }),
  },
  {
    id: 'research-desk',
    label: 'Research desk',
    description: 'Large context, synthesis and verification.',
    selection: selection({ goal: 'research', accessIds: ['google-ai-ultra', 'claude-pro', 'openai-api'] }),
  },
  {
    id: 'local-only',
    label: 'Local only',
    description: 'Nothing leaves your machine.',
    // Both local models are Qwen, so independent review cannot be required here.
    selection: selection({
      goal: 'privacy',
      accessIds: ['local-qwen4', 'local-qwen3.8'],
      harness: 'opencode',
      privacy: 'local-only',
      requireIndependentReview: false,
      maxConcurrentAgents: 1,
    }),
  },
  {
    id: 'free-first',
    label: 'Free first',
    description: 'Free tiers and a local model, with no pay-per-use.',
    selection: selection({
      goal: 'budget',
      accessIds: ['antigravity-free', 'opencode-free', 'local-qwen4'],
      budget: 'free-only',
    }),
  },
]

/** Example shown when exploring the schematic before building a setup. */
export const DEFAULT_SELECTION: UserSelection = PRESETS[0]!.selection
