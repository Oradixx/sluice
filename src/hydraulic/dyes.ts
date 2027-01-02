import { FAMILIES, FAMILY_IDS } from '../catalog'
import type { Family } from '../types'

/** One tracer dye per model family, with its darker fill and its letters. */
export const DYES: Record<Family, { dye: string; fill: string; mark: string }> = FAMILIES

/** Fixed order, so the same set of families always paints the same stream. */
export const FAMILY_ORDER: Family[] = FAMILY_IDS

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
