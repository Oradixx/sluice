import { strToU8, zipSync } from 'fflate'
import type { ExportArtifacts } from '../types.ts'

/** Fixed timestamp, so the same plan always gives the same bytes. */
const MTIME = new Date(2026, 11, 19)

/** Throws on a duplicate path, which would otherwise drop a file without a trace. */
export function buildZip(artifacts: Pick<ExportArtifacts, 'files'>): Uint8Array<ArrayBuffer> {
  const seen = new Set<string>()
  for (const { path } of artifacts.files) {
    // macOS and Windows ignore case when they unzip.
    const key = path.toLowerCase()
    if (seen.has(key)) throw new Error(`Duplicate file in the bundle: ${path}`)
    seen.add(key)
  }
  const entries = Object.fromEntries(artifacts.files.map((f) => [f.path, strToU8(f.content)]))
  return new Uint8Array(zipSync(entries, { level: 6, mtime: MTIME }))
}
