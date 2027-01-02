import * as z from 'zod/mini'
import {
  ACCESS_BY_ID,
  AUTHOR_ROLE_IDS,
  DEFAULT_SELECTION,
  FAMILY_IDS,
  GOALS,
  GOAL_BY_ID,
  HARNESSES,
  HARNESS_BY_ID,
  MAX_CUSTOM_MODELS,
  customKey,
} from '../catalog/index.ts'
import { normalizeSelection } from '../engine/index.ts'
import type { AccessKind, GoalId, TrainingPolicy, UserSelection } from '../types.ts'

const HASH_KEY = 's'
const FORMAT = '1'
export const STORAGE_KEY = 'sluice:selection:v1'
/** Far above any real selection; rejects oversized links before parsing. */
const MAX_ENCODED_LENGTH = 16_000

/** More than the whole catalog, so that ticking everything can still be saved and shared. */
const MAX_ACCESSES = 256

const ids = <T extends string>(items: { id: T }[]) => items.map((i) => i.id) as [T, ...T[]]

/**
 * Also accepts a leading dash, which older versions saved. `normalizeSelection` then drops
 * that model alone: rejecting the ID here would throw away the whole saved plan.
 */
const id = z.string().check(z.regex(/^[A-Za-z0-9._:/#-]{1,80}$/))
/** A custom access ID is a model ID behind the `custom:` namespace. */
const accessId = z.string().check(z.regex(/^(?:custom:)?[A-Za-z0-9._:/#-]{1,80}$/))
/** `accessId/modelId`, and both halves are namespaced for a custom model. */
const routeId = z.string().check(z.regex(/^[A-Za-z0-9._:/#-]{1,200}$/))
const rating = z.literal([1, 2, 3, 4, 5])
const price = z.number().check(z.gte(0), z.lte(10_000))

const OLD_GOALS = ['privacy', 'budget', 'design'] as const

const customModel = z.strictObject({
  id,
  family: z.enum(FAMILY_IDS),
  kind: z.enum(['subscription', 'api', 'free', 'local']),
  contextTokens: z.optional(z.int().check(z.gte(1024), z.lte(20_000_000))),
  capabilities: z.strictObject({
    reasoning: rating, coding: rating, agentic: rating, design: rating, writing: rating, research: rating, speed: rating,
  }),
  trainsOnData: z.enum(['no', 'opt-out', 'yes', 'unknown']),
  pricing: z.optional(z.strictObject({ input: price, output: price })),
})

/**
 * Strict: a link with an unknown field or a free-text value is rejected as a whole. Settings
 * of older versions stay known, so their links and saved plans still open.
 */
const selectionSchema = z.strictObject({
  v: z.literal(1),
  goal: z.enum([...ids(GOALS), ...OLD_GOALS]),
  accessIds: z.array(id).check(z.maxLength(MAX_ACCESSES)),
  trainingOptOutIds: z.array(accessId).check(z.maxLength(MAX_ACCESSES)),
  customModels: z.array(customModel).check(z.maxLength(MAX_CUSTOM_MODELS)),
  harness: z.enum(ids(HARNESSES)),
  privacy: z.optional(z.enum(['standard', 'no-training', 'local-only'])),
  budget: z.enum(['free-only', 'balanced', 'performance']),
  pinnedRoutes: z.partialRecord(z.enum(AUTHOR_ROLE_IDS), routeId),
  localContextTokens: z.literal([32768, 65536, 131072, 262144]),
  requireIndependentReview: z.optional(z.boolean()),
  maxConcurrentAgents: z.int().check(z.gte(1), z.lte(20)),
  allowPaidFallback: z.optional(z.boolean()),
})

/** Validates untrusted data. Returns null instead of a partial selection. */
export function parseSelection(data: unknown): UserSelection | null {
  const parsed = z.safeParse(selectionSchema, data)
  return parsed.success ? normalizeSelection(withoutOldSettings(parsed.data)) : null
}

/**
 * Drops the settings of older versions. None of them may allow a cost, an access or a data
 * use that the old plan refused:
 * - A goal that is gone becomes All-around and keeps its budget.
 * - Without "Allow paid API fallback", every paid backup asks first.
 * - Without "Require independent review", a family may review its own work, with a warning.
 * - The privacy setting kept some accesses out of the plan. They go with it, or the plan would
 *   start to use them unannounced. So does a harness that sends the main session through its
 *   own servers.
 */
function withoutOldSettings({
  privacy = 'standard', goal, requireIndependentReview: _review, allowPaidFallback: _paid, ...rest
}: z.infer<typeof selectionSchema>): UserSelection {
  // Cast: zod types optional keys as `T | undefined`, which is the same shape here.
  const s = { ...rest, goal: goal in GOAL_BY_ID ? (goal as GoalId) : 'all-round' } as UserSelection
  if (privacy === 'standard') return s
  const allowed = (id: string, a?: { kind: AccessKind; trainsOnData: TrainingPolicy }) =>
    a?.kind === 'local' ||
    (privacy === 'no-training' && (a?.trainsOnData === 'no' || (a?.trainsOnData === 'opt-out' && s.trainingOptOutIds.includes(id))))
  const confirmed = privacy === 'no-training' && s.trainingOptOutIds.includes(s.harness)
  return {
    ...s,
    harness: HARNESS_BY_ID[s.harness].cloudSession && !confirmed ? 'generic' : s.harness,
    accessIds: s.accessIds.filter((id) => allowed(id, ACCESS_BY_ID.get(id))),
    customModels: s.customModels.filter((c) => allowed(customKey(c.id), c)),
  }
}

// ----------------------------------------------------------------- share link

/** Every validated field is ASCII, so base64 needs no UTF-8 step. */
const toBase64Url = (text: string): string => btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const fromBase64Url = (text: string): string => atob(text.replace(/-/g, '+').replace(/_/g, '/'))

/** Returns a URL hash such as `#s=1.eyJ2…`. Throws on a selection that could not be decoded again. */
export function encodeSelection(selection: UserSelection): string {
  const valid = parseSelection(selection)
  if (!valid) throw new Error('Cannot share an invalid selection.')
  return `#${HASH_KEY}=${FORMAT}.${toBase64Url(JSON.stringify(withoutClearance(valid)))}`
}

/**
 * Whoever wrote the link cannot vouch for the recipient's data or money. Only the catalog
 * may clear a route here: opt-outs must be confirmed again, and a custom model counts as a
 * paid remote model with an unknown policy. Applied when encoding, so the sender's
 * clearances never leave, and when decoding, against hand-written links. A pin on a deleted
 * custom model goes too, because it would still reveal the model's ID.
 */
function withoutClearance(selection: UserSelection): UserSelection {
  const shared = new Set(selection.customModels.map((c) => `${customKey(c.id)}/${customKey(c.id)}`))
  const pins = Object.entries(selection.pinnedRoutes).filter(([, id]) => !id.startsWith('custom:') || shared.has(id))
  return {
    ...selection,
    pinnedRoutes: Object.fromEntries(pins),
    trainingOptOutIds: [],
    customModels: selection.customModels.map((c) => ({
      ...c,
      kind: 'api' as const,
      contextTokens: c.contextTokens ?? selection.localContextTokens,
      trainsOnData: c.trainsOnData === 'no' ? 'unknown' : c.trainsOnData,
    })),
  }
}

/**
 * Reads a hash from `encodeSelection`. Returns null for anything missing, malformed or
 * unsafe. Training opt-outs never survive: see `withoutClearance`.
 */
export function decodeSelection(hash: string): UserSelection | null {
  if (hash.length > MAX_ENCODED_LENGTH) return null
  const value = new URLSearchParams(hash.replace(/^#/, '')).get(HASH_KEY)
  if (!value?.startsWith(`${FORMAT}.`)) return null
  const shared = parseJson(() => fromBase64Url(value.slice(FORMAT.length + 1)))
  return shared && withoutClearance(shared)
}

function parseJson(read: () => string | null): UserSelection | null {
  try {
    return parseSelection(JSON.parse(read() ?? 'null'))
  } catch {
    return null
  }
}

// --------------------------------------------------------------- localStorage

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

/** Access can throw when storage is blocked, not only when it is missing. */
function defaultStore(): Store | null {
  try {
    return globalThis.localStorage ?? null
  } catch {
    return null
  }
}

/** Returns false when storage is full or blocked. The app keeps working without it. */
export function saveSelection(selection: UserSelection, store: Store | null = defaultStore()): boolean {
  try {
    if (!store) return false
    store.setItem(STORAGE_KEY, JSON.stringify(selection))
    return true
  } catch {
    return false
  }
}

export function loadSelection(store: Store | null = defaultStore()): UserSelection | null {
  return parseJson(() => store?.getItem(STORAGE_KEY) ?? null)
}

export function clearSelection(store: Store | null = defaultStore()): boolean {
  try {
    if (!store) return false
    store.removeItem(STORAGE_KEY)
    return true
  } catch {
    return false
  }
}

/** A share link wins over saved work, and saved work wins over the example. */
export function initialSelection(
  hash: string,
  store: Store | null = defaultStore(),
): { selection: UserSelection; source: 'link' | 'saved' | 'example' } {
  const shared = decodeSelection(hash)
  if (shared) return { selection: shared, source: 'link' }
  const saved = loadSelection(store)
  if (saved) return { selection: saved, source: 'saved' }
  return { selection: DEFAULT_SELECTION, source: 'example' }
}
