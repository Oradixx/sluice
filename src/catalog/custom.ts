import type { AccessModelEntry, AccessSpec, CustomModelSpec, HarnessId, ModelSpec } from '../types.ts'
import { ACCESSES, accessEntry, exportedIds, poolOf } from './accesses.ts'
import { CATALOG_DATE } from './meta.ts'
import { MODEL_BY_ID } from './models.ts'

/**
 * Custom IDs end up in files that agents obey, and share links are untrusted.
 * No spaces, quotes, backticks, brackets or newlines: an ID cannot close a code
 * span or a marker comment. No leading dash: a CLI would read the ID as an option.
 */
export const SAFE_MODEL_ID_PATTERN = /^[A-Za-z0-9._:/#][A-Za-z0-9._:/#-]{0,79}$/

export const MAX_CUSTOM_MODELS = 12

/** Assumed for a custom API model without a price, so "unknown" never looks free. */
const UNKNOWN_API_PRICE = { input: 2, output: 10 }

function customPricing(c: CustomModelSpec) {
  return c.kind === 'api' ? (c.pricing ?? UNKNOWN_API_PRICE) : null
}

export function isSafeModelId(id: string): boolean {
  return SAFE_MODEL_ID_PATTERN.test(id)
}

/** Namespaced, so a custom model can never shadow a catalog model or access. */
export function customKey(id: string): string {
  return `custom:${id}`
}

interface Twin {
  access: AccessSpec
  entry: AccessModelEntry
  /** The ID starts with the name of this access's provider in OpenCode. */
  named: boolean
}

const TWINS = new Map<string, Twin[]>()
for (const access of ACCESSES) {
  for (const entry of access.models) {
    for (const id of new Set(exportedIds(access, entry))) {
      const named = id.startsWith(`${access.reach.opencode?.provider}/`)
      TWINS.set(id, [...(TWINS.get(id) ?? []), { access, entry, named }])
    }
  }
}

/** OpenCode writes the effort after the ID, as in `provider/model#high`: still the same model. */
const twinsOf = ({ id }: CustomModelSpec): Twin[] => TWINS.get(id) ?? TWINS.get(id.replace(/#[^#]*$/, '')) ?? []

/** The same ID is the same model, whatever family the user typed. Otherwise it could review its own work. */
const familyOf = (c: CustomModelSpec) => {
  const twin = twinsOf(c)[0]
  return twin ? MODEL_BY_ID.get(twin.entry.modelId)!.family : c.family
}

/**
 * The catalog offers that can serve this ID. OpenCode sends `zai/glm-5.4` to Z.ai, although a
 * gateway has a model of the same name: there, only the provider named in the ID counts.
 */
function offersOf(c: CustomModelSpec, harness: HarnessId): Twin[] {
  if (c.kind === 'local') return []
  const forOpenCode = c.id.includes('/') && (harness === 'opencode' || c.id.includes('#'))
  return twinsOf(c).filter((t) => t.access.kind !== 'local' && (t.named || !forOpenCode))
}

/**
 * The catalog quota that this ID uses: the one the user owns, else the only one that serves the ID.
 * When several do and the user owns none, nothing tells which, so the model keeps a quota of its own.
 */
function quotaOf(c: CustomModelSpec, twins: Twin[], owned: ReadonlySet<string>): Twin | undefined {
  const mine = twins.filter((t) => owned.has(t.access.id))
  if (mine.length > 0) return mine.find((t) => t.access.kind === c.kind) ?? mine[0]
  return new Set(twins.map((t) => poolOf(t.access, t.entry.modelId))).size === 1 ? twins[0] : undefined
}

/** The reseller behind this ID. Its plans share it, so it can be known even when the quota is not. */
function gatewayOf(twins: Twin[]): string | undefined {
  const gateways = new Set(twins.map((t) => t.access.gateway))
  return gateways.size === 1 ? [...gateways][0] : undefined
}

export function customModel(c: CustomModelSpec): ModelSpec {
  const evidence = { confidence: 'low', asOf: CATALOG_DATE, sources: [], note: 'Entered by the user.' } as const
  return {
    id: customKey(c.id),
    label: c.id,
    family: familyOf(c),
    contextTokens: c.contextTokens ?? null,
    efforts: ['low', 'medium', 'high'],
    capabilities: c.capabilities,
    pricing: customPricing(c),
    evidence: { facts: { ...evidence, sources: [] }, ratings: { ...evidence, sources: [] } },
  }
}

export function customAccess(c: CustomModelSpec, owned: ReadonlySet<string>, harness: HarnessId): AccessSpec {
  const id = customKey(c.id)
  const offers = offersOf(c, harness)
  const quota = quotaOf(c, offers, owned)
  const gateway = gatewayOf(quota ? [quota] : offers)
  const entry = accessEntry(id, customPricing(c), c.kind, c.id)
  return {
    id,
    providerId: 'custom',
    label: 'Custom model',
    plan: 'Custom model',
    tier: '',
    ...(gateway ? { gateway } : {}),
    kind: c.kind,
    reach: {},
    price: c.kind === 'api' ? 'pay per use' : c.kind === 'local' ? 'your hardware' : c.kind,
    capacity: quota?.access.capacity ?? null,
    pool: c.kind === 'local' ? 'local' : quota ? poolOf(quota.access, quota.entry.modelId) : id,
    trainsOnData: c.kind === 'local' ? 'no' : c.trainsOnData,
    trainingNote: 'Declared by the user.',
    models: [{ ...entry, drain: quota?.entry.drain ?? entry.drain, fixedEffort: true }],
    evidence: { confidence: 'low', asOf: CATALOG_DATE, sources: [], note: 'Entered by the user.' },
  }
}
