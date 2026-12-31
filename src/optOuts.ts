import { ACCESSES, HARNESS_BY_ID, customKey } from './catalog'
import type { UserSelection } from './types'

/** Selected accesses whose provider offers a training opt-out, and a harness that needs its own. */
export const optOutsOf = (s: UserSelection): { id: string; label: string }[] => [
  ...ACCESSES.filter((a) => a.trainsOnData === 'opt-out' && s.accessIds.includes(a.id)),
  ...s.customModels.filter((m) => m.trainsOnData === 'opt-out').map((m) => ({ id: customKey(m.id), label: m.id })),
  ...(s.privacy === 'no-training' && HARNESS_BY_ID[s.harness].cloudSession
    ? [{ id: s.harness, label: `${HARNESS_BY_ID[s.harness].label} (Privacy Mode)` }]
    : []),
]

export const pendingOptOuts = (s: UserSelection) => optOutsOf(s).filter((a) => !s.trainingOptOutIds.includes(a.id))
