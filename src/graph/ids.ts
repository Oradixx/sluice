import type { AuthorRoleId } from '../types.ts'

/** Stable IDs shared by the layout and the simulator. */
export const ORCHESTRATOR_NODE = 'orchestrator'
/** Where a role's work happens. The orchestrator's own work shows at the column 02 junction. */
export const workNode = (role: AuthorRoleId): string => (role === 'orchestrator' ? 'junction:orchestrator' : `role:${role}`)
export const reviewerNode = (role: AuthorRoleId): string => `reviewer:${role}`
export const fallbackNode = (role: AuthorRoleId): string => `fallback:${role}`

export const delegationEdge = (role: AuthorRoleId): string => `delegation:${role}`
export const reviewEdge = (role: AuthorRoleId): string => `review:${role}`
export const fallbackEdge = (role: AuthorRoleId): string => `fallback:${role}`
export const fallbackReviewEdge = (role: AuthorRoleId): string => `fallback-review:${role}`
