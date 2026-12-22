import type { Family } from '../types'

/**
 * One tracer dye per model family. `dye` colors water and is never a text background.
 * `fill` is the darker cut of the same dye: white text on it stays above 4.5:1.
 */
export const DYES: Record<Family, { dye: string; fill: string; mark: string }> = {
  anthropic: { dye: '#F0287D', fill: '#C4125A', mark: 'AN' },
  openai: { dye: '#16BF5C', fill: '#0A743A', mark: 'OA' },
  google: { dye: '#2463F2', fill: '#1A4BC9', mark: 'GO' },
  mistral: { dye: '#FF8A1F', fill: '#A84B00', mark: 'MI' },
  deepseek: { dye: '#7B3CEB', fill: '#5F27BE', mark: 'DS' },
  meta: { dye: '#E5402C', fill: '#B02716', mark: 'ME' },
  qwen: { dye: '#0BB0C4', fill: '#04707D', mark: 'QW' },
  other: { dye: '#93A01C', fill: '#5C660A', mark: 'OT' },
}

/** Fixed order, so the same set of families always paints the same stream. */
export const FAMILY_ORDER = Object.keys(DYES) as Family[]

/** Undyed water. */
export const CLEAR = '#CFE6E8'

export const dyeOf = (family: Family): string => DYES[family].dye

export const sortFamilies = (families: Iterable<Family>): Family[] => {
  const present = new Set(families)
  return FAMILY_ORDER.filter((f) => present.has(f))
}

const channels = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))

/** Two dyes meeting in a canal stay luminous instead of turning to mud. */
export const mixDyes = (a: string, b: string): string => {
  const other = channels(b)
  return `rgb(${channels(a)
    .map((v, i) => Math.max(v, other[i]))
    .join(' ')})`
}

/** A checked well, shared by its families. Fills, so that a white tick stays readable. */
export function wellDye(families: Family[]): string {
  if (families.length === 1) return DYES[families[0]].fill
  const step = 100 / families.length
  return `conic-gradient(${families.map((f, i) => `${DYES[f].fill} ${i * step}% ${(i + 1) * step}%`).join(', ')})`
}
