/**
 * Compares the catalog with models.dev, the public list behind OpenCode, and prints what differs.
 *   node scripts/check-catalog.ts [saved copy of https://models.dev/api.json]
 * Run it before a new catalog date. It only points at pages to read again: a difference may
 * be an error on either side, and plans, quotas, terms and ratings are not in that list.
 * Fails when OpenCode no longer knows a provider or a model ID that the catalog exports.
 */
import { readFileSync } from 'node:fs'
import { ACCESSES, MODEL_BY_ID } from '../src/catalog/index.ts'

interface Listed {
  cost?: { input?: number; output?: number }
  limit?: { context?: number }
  status?: string
  reasoning_options?: { type: string; values?: string[] }[]
}
type Listing = Record<string, { models: Record<string, Listed> }>

/** Local servers and connectors: OpenCode knows them, the list does not. */
const UNLISTED = ['ollama', 'claude-agent']

const file = process.argv[2]
const list: Listing = file ? JSON.parse(readFileSync(file, 'utf8')) : await (await fetch('https://models.dev/api.json')).json()

const missing: string[] = []
const different = new Set<string>()
let compared = 0
for (const access of ACCESSES) {
  const way = access.reach.opencode
  if (!way || UNLISTED.includes(way.provider)) continue
  const provider = list[way.provider]
  if (!provider) {
    missing.push(`${access.id}: no provider "${way.provider}"`)
    continue
  }
  for (const entry of access.models) {
    const model = MODEL_BY_ID.get(entry.modelId)!
    const id = way.aliases?.[entry.modelId] ?? entry.nativeId
    const listed = provider.models[id]
    const name = `${way.provider}/${id}`
    compared++
    if (!listed) {
      missing.push(`${access.id}: no model "${name}"`)
      continue
    }
    if (listed.status === 'deprecated') different.add(`${name}: marked as deprecated`)
    const context = listed.limit?.context
    if (context && model.contextTokens && context < model.contextTokens * 0.9) {
      different.add(`${name}: context ${context}, catalog ${model.contextTokens}`)
    }
    // A plan lists its models at no cost, so only pay-per-use prices can be compared.
    if (access.kind === 'api' && listed.cost && model.pricing) {
      for (const side of ['input', 'output'] as const) {
        const price = listed.cost[side]
        if (price !== undefined && Math.abs(price - model.pricing[side]) > model.pricing[side] * 0.05) {
          different.add(`${name}: ${side} $${price} per 1M tokens, catalog $${model.pricing[side]}`)
        }
      }
    }
    const levels = listed.reasoning_options?.find((o) => o.type === 'effort')?.values ?? []
    const unknown = entry.fixedEffort ? [] : model.efforts.filter((effort) => !levels.includes(effort))
    if (unknown.length > 0) different.add(`${name}: effort ${unknown.join(', ')} not listed (${levels.join(', ') || 'none'})`)
  }
}

for (const line of different) console.log(`differs  ${line}`)
for (const line of missing) console.log(`MISSING  ${line}`)
console.log(`${compared} model IDs compared, ${different.size} differences, ${missing.length} missing`)
process.exitCode = missing.length > 0 ? 1 : 0
