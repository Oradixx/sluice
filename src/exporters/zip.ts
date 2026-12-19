import { strToU8, zipSync } from 'fflate'
import type { ExportArtifacts } from '../types.ts'

/** Fixed timestamp, so the same plan always gives the same bytes. */
const MTIME = new Date(2026, 11, 19)

export function buildZip(artifacts: Pick<ExportArtifacts, 'files'>): Uint8Array<ArrayBuffer> {
  const entries = Object.fromEntries(artifacts.files.map((f) => [f.path, strToU8(f.content)]))
  return new Uint8Array(zipSync(entries, { level: 6, mtime: MTIME }))
}
