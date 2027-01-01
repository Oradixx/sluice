import type { AccessSpec } from '../types.ts'
import { PROVIDERS } from './accesses.ts'
import { MODEL_BY_ID } from './models.ts'
import { toolName } from './tools.ts'

/** What people type: a plan, its provider, its own tool ("codex") or a model. */
const TEXT: ReadonlyMap<string, string> = new Map(
  PROVIDERS.flatMap((p) =>
    p.accesses.map((a): [string, string] => [
      a.id,
      [p.label, a.label, a.kind, toolName(a), ...a.models.flatMap((m) => [m.modelId, MODEL_BY_ID.get(m.modelId)!.label])].join(' ').toLowerCase(),
    ]),
  ),
)

/** Every word must be found, in any order. */
export function accessFilter(query: string): (access: Pick<AccessSpec, 'id'>) => boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  return ({ id }) => words.every((word) => TEXT.get(id)!.includes(word))
}
