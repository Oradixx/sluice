import { ACCESSES, customKey } from './catalog'
import type { UserSelection } from './types'

/** Selected accesses whose provider offers a training opt-out. */
export const optOutsOf = (s: UserSelection): { id: string; label: string }[] => [
  ...ACCESSES.filter((a) => a.trainsOnData === 'opt-out' && s.accessIds.includes(a.id)),
  ...s.customModels.filter((m) => m.trainsOnData === 'opt-out').map((m) => ({ id: customKey(m.id), label: m.id })),
]

export const pendingOptOuts = (s: UserSelection) => optOutsOf(s).filter((a) => !s.trainingOptOutIds.includes(a.id))
