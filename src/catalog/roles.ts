import type { AuthorRoleId, Dim, OrchestrationRole, RoleId } from '../types.ts'

export const DIMS: Dim[] = ['reasoning', 'coding', 'agentic', 'design', 'writing', 'research', 'speed']

/** Order matches `DIMS`. */
function weights(...w: [number, number, number, number, number, number, number]): Record<Dim, number> {
  const [reasoning, coding, agentic, design, writing, research, speed] = w
  return { reasoning, coding, agentic, design, writing, research, speed }
}

export const ROLES: OrchestrationRole[] = [
  {
    id: 'orchestrator',
    label: 'Orchestrator',
    description: 'Understands the request, delegates, and handles small edits directly.',
    triggers: ['planning, triage and small edits'],
    weights: weights(30, 10, 45, 0, 10, 0, 5),
    minContext: 64_000, floorSlack: 2000, enough: 5, volume: 3, baseEffort: 'medium',
  },
  {
    id: 'research',
    label: 'Research',
    description: 'Reads large inputs and returns a sourced summary.',
    triggers: ['reading a large codebase or document', 'web research', 'comparing sources'],
    weights: weights(20, 0, 0, 0, 10, 50, 20),
    minContext: 64_000, floorSlack: 4000, enough: 4, volume: 2, baseEffort: 'medium',
  },
  {
    id: 'coding',
    label: 'Standard coding',
    description: 'Implements well-scoped changes with a known cause.',
    triggers: ['a feature or bug fix with a known cause and scope'],
    weights: weights(10, 50, 30, 0, 0, 0, 10),
    minContext: 64_000, floorSlack: 2000, enough: 4, volume: 4, baseEffort: 'medium',
  },
  {
    id: 'complex',
    label: 'Complex coding',
    description: 'Solves problems that span modules or have no known cause.',
    triggers: ['an unknown root cause', 'concurrency', 'a change across several modules', 'a data format change'],
    weights: weights(35, 40, 25, 0, 0, 0, 0),
    minContext: 64_000, floorSlack: 1000, enough: 5, volume: 2, baseEffort: 'high',
  },
  {
    id: 'design',
    label: 'Design & UI',
    description: 'Designs and builds interfaces.',
    triggers: ['interface design', 'layout, styling or UX work'],
    weights: weights(10, 25, 0, 60, 5, 0, 0),
    minContext: 64_000, floorSlack: 2000, enough: 5, volume: 1, baseEffort: 'high',
  },
  {
    id: 'architecture',
    label: 'Architecture',
    description: 'Makes decisions that are expensive to reverse.',
    triggers: ['system design', 'a technical decision that is hard to reverse'],
    weights: weights(55, 20, 0, 0, 15, 10, 0),
    minContext: 64_000, floorSlack: 1000, enough: 5, volume: 1, baseEffort: 'high',
  },
  {
    id: 'writing',
    label: 'Writing',
    description: 'Produces documentation, articles and announcements.',
    triggers: ['documentation', 'articles, announcements or other prose'],
    weights: weights(20, 0, 0, 0, 65, 15, 0),
    minContext: 64_000, floorSlack: 2000, enough: 4, volume: 1, baseEffort: 'medium',
  },
  {
    id: 'mechanical',
    label: 'Mechanical',
    description: 'Runs repetitive, easily verified work.',
    triggers: ['renames, formatting and bulk edits', 'boilerplate or simple tests'],
    weights: weights(0, 30, 25, 0, 0, 0, 45),
    minContext: 32_000, floorSlack: 4000, enough: 3, volume: 3, baseEffort: 'low',
  },
  {
    id: 'review',
    label: 'Independent review',
    description: 'Checks work written by another model family.',
    triggers: ['reviewing critical work', 'reviewing on request'],
    weights: weights(45, 40, 10, 0, 0, 5, 0),
    minContext: 64_000, floorSlack: 1500, enough: 5, volume: 0, baseEffort: 'high',
  },
]

export const ROLE_BY_ID = Object.fromEntries(ROLES.map((r) => [r.id, r])) as Record<RoleId, OrchestrationRole>

/** Work that needs a review. For the rest, a passing test is enough. Shared by the exports and the simulator. */
export const CRITICAL_WORK = ['security', 'data loss', 'backups', 'concurrency', 'public release']

/** Specific work comes before general work, because the first match wins. Shared by the export and the simulator. */
export const ROUTING_ORDER: Exclude<AuthorRoleId, 'orchestrator'>[] = ['mechanical', 'architecture', 'complex', 'design', 'writing', 'research', 'coding']

export const AUTHOR_ROLE_IDS: AuthorRoleId[] = ROLES.map((r) => r.id).filter((id): id is AuthorRoleId => id !== 'review')
