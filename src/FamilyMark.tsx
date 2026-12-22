import type { CSSProperties } from 'react'
import { familyLabel } from './engine'
import { DYES } from './hydraulic/dyes'
import type { Family } from './types'

/** Two letters on the family's dye, so review independence never depends on color vision. */
export function FamilyMark({ family }: { family: Family }) {
  return (
    <span className="mark" role="img" aria-label={familyLabel(family)} title={familyLabel(family)} style={{ '--fill': DYES[family].fill } as CSSProperties}>
      {DYES[family].mark}
    </span>
  )
}
