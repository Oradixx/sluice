import type { AccessKind, AccessModelEntry, AccessSpec, ModelPricing, Provider } from '../types.ts'
import { CATALOG_DATE } from './meta.ts'
import { MODEL_BY_ID } from './models.ts'
import { OFFERS, type Offer } from './offers.ts'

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

function access(providerId: string, o: Offer): AccessSpec {
  return {
    id: o.id,
    providerId,
    label: o.label,
    kind: o.kind,
    reach: o.reach,
    price: o.price,
    capacity: o.capacity,
    pool: o.pool ?? o.id,
    ...(o.poolLabel ? { poolLabel: o.poolLabel } : {}),
    ...(o.separateQuotas ? { separateQuotas: o.separateQuotas } : {}),
    trainsOnData: o.training,
    trainingNote: o.trainingNote,
    models: o.models.map((id) => {
      const entry = accessEntry(id, MODEL_BY_ID.get(id)?.pricing ?? null, o.kind, o.nativeIds?.[id])
      const factor = o.separateQuotas?.find((q) => q.modelIds.includes(id))?.drainFactor ?? 1
      const note = o.modelNotes?.[id]
      return { ...entry, drain: (o.drains?.[id] ?? entry.drain) * factor, ...(note ? { trainingNote: note } : {}) }
    }),
    ...(o.notes ? { notes: o.notes } : {}),
    evidence: { confidence: o.confidence ?? 'high', asOf: CATALOG_DATE, sources: o.sources },
  }
}

/** Accesses grouped for the "Your stack" picker. */
export const PROVIDERS: Provider[] = OFFERS.map(({ id, label, accesses }) => ({
  id,
  label,
  accesses: accesses.map((o) => access(id, o)),
}))

export const ACCESSES: AccessSpec[] = PROVIDERS.flatMap((p) => p.accesses)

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
