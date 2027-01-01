import type { PresetSpec, UserSelection } from '../types.ts'

/** Presets that keep the default harness include a Claude plan, so Claude Code can host them without another tool. */
function selection(overrides: Partial<UserSelection>): UserSelection {
  return {
    v: 1,
    goal: 'all-round',
    accessIds: [],
    trainingOptOutIds: [],
    customModels: [],
    harness: 'claude-code',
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
    id: 'free-first',
    label: 'Free first',
    description: 'Free tiers and a local model, with no pay-per-use.',
    selection: selection({
      goal: 'budget',
      accessIds: ['antigravity-free', 'opencode-free', 'local-muse-glimmer'],
      harness: 'antigravity',
      budget: 'free-only',
    }),
  },
  {
    id: 'local-only',
    label: 'Local only',
    description: 'Nothing leaves your machine.',
    selection: selection({
      accessIds: ['local-muse-glimmer', 'local-qwen4'],
      harness: 'opencode',
      maxConcurrentAgents: 1,
    }),
  },
]

/** The preset this selection still matches in every setting. */
export const presetOf = (s: UserSelection) =>
  PRESETS.find((p) =>
    (Object.keys(p.selection) as (keyof UserSelection)[]).every((k) => JSON.stringify(p.selection[k]) === JSON.stringify(s[k])),
  )

/** Example shown when exploring the schematic before building a setup. */
export const DEFAULT_SELECTION: UserSelection = PRESETS[0]!.selection
