import {
  ACCESSES,
  ACCESS_BY_ID,
  AUTHOR_ROLE_IDS,
  MAX_CUSTOM_MODELS,
  MODELS,
  customAccess,
  customKey,
  customModel,
  dispatchRule,
  goalProfile,
  isSafeModelId,
  poolOf,
} from '../catalog/index.ts'
import type { AccessModelEntry, AccessSpec, AuthorRoleId, GoalProfile, ModelSpec, Route, UserSelection } from '../types.ts'

/** Everything the engine needs, resolved once per plan. */
export interface EngineContext {
  selection: UserSelection
  goal: GoalProfile
  models: ReadonlyMap<string, ModelSpec>
  accesses: ReadonlyMap<string, AccessSpec>
  /** Every owned route, sorted by ID so that input order never matters. */
  routes: Route[]
  /** Author roles the goal keeps enabled. */
  roles: AuthorRoleId[]
  /** By route ID. */
  entries: ReadonlyMap<string, AccessModelEntry>
  /** Quota units that each pool holds. */
  capacity: ReadonlyMap<string, number>
}

const unique = <T>(items: T[]): T[] => [...new Set(items)]

/**
 * Drops unknown accesses, unsafe custom models and the opt-out of any access no longer owned.
 * Pins survive, so they can become valid again.
 */
export function normalizeSelection(selection: UserSelection): UserSelection {
  const accessIds = unique(selection.accessIds).filter((id) => ACCESS_BY_ID.has(id))
  const owned = new Set(accessIds)
  const seen = new Set<string>()
  const customModels = selection.customModels
    .filter((c) => isSafeModelId(c.id) && !seen.has(c.id) && seen.add(c.id))
    .slice(0, MAX_CUSTOM_MODELS)
  const customAccessIds = new Set(customModels.map((c) => customKey(c.id)))
  const pinnedRoutes: UserSelection['pinnedRoutes'] = {}
  for (const role of AUTHOR_ROLE_IDS) {
    const pin = selection.pinnedRoutes[role]
    if (pin) pinnedRoutes[role] = pin
  }
  return {
    ...selection,
    accessIds,
    customModels,
    pinnedRoutes,
    trainingOptOutIds: unique(selection.trainingOptOutIds).filter((id) => owned.has(id) || customAccessIds.has(id)),
    maxConcurrentAgents: Math.min(20, Math.max(1, Math.trunc(selection.maxConcurrentAgents) || 1)),
  }
}

export function buildContext(input: UserSelection): EngineContext {
  const selection = normalizeSelection(input)
  const owned = new Set(selection.accessIds)
  const accesses = [...ACCESSES.filter((a) => owned.has(a.id)), ...selection.customModels.map((c) => customAccess(c, owned))]
  const models = new Map([...MODELS, ...selection.customModels.map(customModel)].map((m) => [m.id, m]))
  const routes = accesses
    .flatMap((access) =>
      access.models.map((entry): Route => ({
        id: `${access.id}/${entry.modelId}`,
        modelId: entry.modelId,
        accessId: access.id,
        nativeId: entry.nativeId,
        family: models.get(entry.modelId)!.family,
        pool: poolOf(access, entry.modelId),
        dispatch: dispatchRule(selection.harness, access.id).dispatch,
      })),
    )
    .sort((a, b) => compareIds(a.id, b.id))
  // Free only keeps the user away from pay-per-use APIs. It must not weaken a plan they already pay for,
  // so only a team without any subscription gets lighter models: its quotas are small and nothing tops them up.
  const light = selection.budget === 'free-only' && !accesses.some((a) => a.kind === 'subscription')
  const goal = goalProfile(selection.goal, light)
  const capacity = new Map<string, number>()
  for (const a of accesses) {
    for (const pool of [a.pool, ...(a.separateQuotas ?? []).map((q) => q.pool)]) if (!capacity.has(pool)) capacity.set(pool, a.capacity ?? Infinity)
  }
  return {
    selection,
    goal,
    models,
    accesses: new Map(accesses.map((a) => [a.id, a])),
    routes,
    roles: AUTHOR_ROLE_IDS.filter((role) => goal.roleImportance[role] > 0),
    entries: new Map(accesses.flatMap((a) => a.models.map((m) => [`${a.id}/${m.modelId}`, m] as const))),
    capacity,
  }
}

/** Locale-independent, so plans are identical on every machine. */
export function compareIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

export const modelOf = (route: Route, ctx: EngineContext): ModelSpec => ctx.models.get(route.modelId)!
export const accessOf = (route: Route, ctx: EngineContext): AccessSpec => ctx.accesses.get(route.accessId)!
export const entryOf = (route: Route, ctx: EngineContext): AccessModelEntry => ctx.entries.get(route.id)!

export const contextTokensOf = (route: Route, ctx: EngineContext): number =>
  modelOf(route, ctx).contextTokens ?? ctx.selection.localContextTokens

export const isPaidPerUse = (route: Route, ctx: EngineContext): boolean => accessOf(route, ctx).kind === 'api'

/** The reseller behind a route, when it can fail for all its models at once. */
export function gatewayOf({ accessId }: Route): string | undefined {
  const access = ACCESS_BY_ID.get(accessId)
  return access?.gateway ? access.providerId : undefined
}
