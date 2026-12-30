import { ACCESS_BY_ID, DEFAULT_SELECTION, MODEL_BY_ID } from '../src/catalog/index.ts'
import type { CustomModelSpec, Dim, Rating, Route, UserSelection } from '../src/types.ts'

/** T3 Code hosts most accesses natively (Copilot needs its CLI), so the harness rarely restricts a test. */
export function select(overrides: Partial<UserSelection> = {}): UserSelection {
  return { ...DEFAULT_SELECTION, harness: 't3-code', ...overrides }
}

export function flatRatings(r: Rating): Record<Dim, Rating> {
  return { reasoning: r, coding: r, agentic: r, design: r, writing: r, research: r, speed: r }
}

export function custom(overrides: Partial<CustomModelSpec> = {}): CustomModelSpec {
  return {
    id: 'acme/model-1',
    family: 'other',
    kind: 'api',
    contextTokens: 200_000,
    capabilities: flatRatings(4),
    trainsOnData: 'no',
    ...overrides,
  }
}

/** Second, independent statement of the hard filters, written from the catalog alone. */
export function violatesPolicy(route: Route, s: UserSelection): boolean {
  const access = ACCESS_BY_ID.get(route.accessId)!
  if (s.privacy === 'local-only' && access.kind !== 'local') return true
  if (s.privacy === 'no-training') {
    // A preview model has its own policy, which no opt-out changes.
    const policy = access.models.find((m) => m.modelId === route.modelId)!.trainsOnData ?? access.trainsOnData
    const confirmed = policy === 'opt-out' && s.trainingOptOutIds.includes(access.id)
    if (policy !== 'no' && !confirmed) return true
  }
  return s.budget === 'free-only' && access.kind === 'api'
}

export const contextOf = (route: Route, s: UserSelection): number =>
  MODEL_BY_ID.get(route.modelId)!.contextTokens ?? s.localContextTokens

/** Small deterministic generator, so random cases are reproducible. */
export function seeded(seed: number) {
  let state = seed >>> 0
  const next = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 2 ** 32
  }
  return {
    pick: <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)]!,
    sample: <T>(items: readonly T[], size: number): T[] =>
      items.map((item) => ({ item, key: next() })).sort((a, b) => a.key - b.key).slice(0, size).map((x) => x.item),
    chance: (p: number) => next() < p,
  }
}
