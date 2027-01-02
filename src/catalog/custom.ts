import type { AccessSpec, CustomModelSpec, ModelSpec } from '../types.ts'
import { accessEntry } from './accesses.ts'
import { CATALOG_DATE } from './meta.ts'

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

export function customModel(c: CustomModelSpec): ModelSpec {
  const evidence = { confidence: 'low', asOf: CATALOG_DATE, sources: [], note: 'Entered by the user.' } as const
  return {
    id: customKey(c.id),
    label: c.id,
    family: c.family,
    contextTokens: c.contextTokens ?? null,
    efforts: ['low', 'medium', 'high'],
    capabilities: c.capabilities,
    pricing: customPricing(c),
    evidence: { facts: { ...evidence, sources: [] }, ratings: { ...evidence, sources: [] } },
  }
}

export function customAccess(c: CustomModelSpec): AccessSpec {
  const id = customKey(c.id)
  return {
    id,
    providerId: 'custom',
    label: 'Custom model',
    plan: 'Custom model',
    tier: '',
    kind: c.kind,
    reach: {},
    price: c.kind === 'api' ? 'pay per use' : c.kind === 'local' ? 'your hardware' : c.kind,
    capacity: null,
    pool: c.kind === 'local' ? 'local' : id,
    trainsOnData: c.kind === 'local' ? 'no' : c.trainsOnData,
    trainingNote: 'Declared by the user.',
    models: [{ ...accessEntry(id, customPricing(c), c.kind, c.id), fixedEffort: true }],
    evidence: { confidence: 'low', asOf: CATALOG_DATE, sources: [], note: 'Entered by the user.' },
  }
}
