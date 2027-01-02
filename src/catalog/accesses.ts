import type { AccessKind, AccessModelEntry, AccessSpec, ModelPricing, Provider } from '../types.ts'
import { MODEL_BY_ID } from './models.ts'
import { OFFERS, type Offer, type OfferGroup } from './offers.ts'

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

function access(group: OfferGroup, o: Offer): AccessSpec {
  const tier = o.tier ?? o.label.slice(o.label.lastIndexOf(' ') + 1)
  return {
    id: o.id,
    providerId: group.id,
    label: o.label,
    plan: o.label.slice(0, -tier.length).trim() || o.label,
    tier,
    ...(o.common ? { common: true } : {}),
    ...(group.gateway ? { gateway: group.id } : {}),
    kind: o.kind,
    reach: o.reach,
    price: o.price,
    capacity: o.capacity,
    pool: o.pool ?? o.id,
    ...(o.poolLabel ? { poolLabel: o.poolLabel } : {}),
    ...(o.separateQuotas ? { separateQuotas: o.separateQuotas } : {}),
    trainsOnData: o.training,
    trainingNote: o.trainingNote,
    ...(o.overflow ? { overflow: o.overflow } : {}),
    models: o.models.map((id) => {
      const entry = accessEntry(id, MODEL_BY_ID.get(id)?.pricing ?? null, o.kind, o.nativeIds?.[id])
      const factor = o.separateQuotas?.find((q) => q.modelIds.includes(id))?.drainFactor ?? 1
      const rate = o.rates?.[id]
      const note = o.modelNotes?.[id]
      const condition = o.modelConditions?.[id]
      return {
        ...entry,
        // A generous limit is still a limit: only a local model drains nothing.
        drain: Math.max(Math.min(entry.drain, 1), Math.round((o.drains?.[id] ?? entry.drain) * factor * (rate ?? 1))),
        ...(rate ? { quotaRate: rate } : {}),
        ...(o.kind === 'local' || o.fixedEffort?.includes(id) ? { fixedEffort: true } : {}),
        ...(note ? { trainingNote: note } : {}),
        ...(condition ? { condition } : {}),
      }
    }),
    ...(o.notes ? { notes: o.notes } : {}),
    evidence: { confidence: o.confidence ?? 'high', asOf: group.checked, sources: o.sources },
  }
}

/** Accesses grouped for the "Your stack" picker. */
export const PROVIDERS: Provider[] = OFFERS.map((group) => ({
  id: group.id,
  label: group.label,
  accesses: group.accesses.map((o) => access(group, o)),
}))

export const ACCESSES: AccessSpec[] = PROVIDERS.flatMap((p) => p.accesses)

export const ACCESS_BY_ID: ReadonlyMap<string, AccessSpec> = new Map(ACCESSES.map((a) => [a.id, a]))

/** The quota pool that a model draws from through an access. */
export const poolOf = (access: AccessSpec, modelId: string): string =>
  access.separateQuotas?.find((q) => q.modelIds.includes(modelId))?.pool ?? access.pool

/** Every ID that an export can write for a model: bare, and with the provider that OpenCode puts first. */
export function exportedIds({ reach: { opencode } }: AccessSpec, { modelId, nativeId }: AccessModelEntry): string[] {
  if (!opencode) return [nativeId]
  const id = opencode.aliases?.[modelId] ?? nativeId
  return [nativeId, id, `${opencode.provider}/${id}`]
}

/** Catalog names for quota pools. Custom pools are absent, because their IDs are not trusted prose. */
export const POOL_LABELS: ReadonlyMap<string, string> = new Map([
  ...ACCESSES.map((a): [string, string] => [a.pool, a.poolLabel ?? a.label]),
  ...ACCESSES.flatMap((a) => (a.separateQuotas ?? []).map((q): [string, string] => [q.pool, q.label])),
  ['local', 'local hardware'],
])
