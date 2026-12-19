import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC = join(import.meta.dirname, '../src')
const PURE = ['catalog', 'engine', 'simulator', 'graph', 'exporters', 'state']
const files = [
  'types.ts',
  ...PURE.flatMap((dir) => readdirSync(join(SRC, dir), { recursive: true, encoding: 'utf8' }).map((f) => join(dir, f))),
].filter((f) => /\.[cm]?[jt]sx?$/.test(f))

/** Static imports, re-exports, side-effect imports and dynamic imports. */
const IMPORT = /^(?:import|export)\b[^'"]*?\bfrom\s*['"]([^'"]+)['"]|^import\s*['"]([^'"]+)['"]|\bimport\(\s*['"]([^'"]+)['"]/gm
const imports = (source: string) => [...source.matchAll(IMPORT)].map((m) => (m[1] ?? m[2] ?? m[3])!)
const ALLOWED_PACKAGES = new Set(['fflate', 'zod/mini'])

describe('pure modules', () => {
  it('cover every pure directory', () => {
    for (const dir of PURE) expect(files.some((f) => f.startsWith(dir))).toBe(true)
  })

  it.each(files)('%s imports no React, no JSX and no other package', (file) => {
    expect(file).not.toMatch(/x$/)
    const external = imports(readFileSync(join(SRC, file), 'utf8')).filter((i) => !i.startsWith('.'))
    expect(external.filter((i) => !ALLOWED_PACKAGES.has(i))).toEqual([])
  })

  it.each(files)('%s makes no network call and does not read the clock', (file) => {
    const source = readFileSync(join(SRC, file), 'utf8')
    expect(source).not.toMatch(/\bfetch\(|XMLHttpRequest|WebSocket|Date\.now|new Date\(\)|Math\.random|\bdocument\.|\bwindow\./)
  })
})
