import type { AccessSpec } from '../types.ts'
import { PROVIDERS, exportedIds } from './accesses.ts'
import { MODEL_BY_ID } from './models.ts'
import { toolName } from './tools.ts'

/**
 * What people type: a plan, its provider, its own tool ("codex"), a model, or an ID copied from an export.
 * `names` leaves out what precedes the slash in an ID: "google" finds Google, not every gateway that resells it.
 */
const TEXT: ReadonlyMap<string, { names: string; ids: string }> = new Map(
  PROVIDERS.flatMap((p) =>
    p.accesses.map((a): [string, { names: string; ids: string }] => {
      const ids = a.models.flatMap((m) => exportedIds(a, m))
      const models = a.models.flatMap((m) => [m.modelId, MODEL_BY_ID.get(m.modelId)!.label])
      const names = [p.label, a.label, a.kind, toolName(a), ...models, ...ids.map((id) => id.slice(id.lastIndexOf('/') + 1))]
      return [a.id, { names: names.join(' ').toLowerCase(), ids: ids.join(' ').toLowerCase() }]
    }),
  ),
)

/** Every word must be found, in any order. */
export function accessFilter(query: string): (access: Pick<AccessSpec, 'id'>) => boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  return ({ id }) => {
    const { names, ids } = TEXT.get(id)!
    return words.every((word) => (word.includes('/') ? ids : names).includes(word))
  }
}
