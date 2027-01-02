import type { BudgetMode, GoalId, GoalProfile, RoleId } from '../types.ts'

const BASE: Record<RoleId, number> = {
  orchestrator: 3, research: 3, coding: 3, complex: 3, design: 3, architecture: 3, writing: 3, mechanical: 3, review: 3,
}

export const GOALS: GoalProfile[] = [
  {
    id: 'all-round',
    label: 'All-around',
    description: 'Balance skills across tasks.',
    dimensionMultiplier: {},
    roleImportance: BASE,
    effortShift: {},
  },
  {
    id: 'coding',
    label: 'Coding',
    description: 'Implementation and code review.',
    dimensionMultiplier: { coding: 1.5, agentic: 1.25 },
    roleImportance: { ...BASE, coding: 5, complex: 5, architecture: 4, review: 5, design: 2, writing: 1 },
    effortShift: { coding: 1 },
  },
  {
    id: 'research',
    label: 'Research & Analysis',
    description: 'Comparing and checking sources.',
    dimensionMultiplier: { research: 1.5, reasoning: 1.25 },
    roleImportance: { ...BASE, research: 5, writing: 4, architecture: 3, coding: 2, complex: 2, design: 1, mechanical: 2 },
    effortShift: { research: 1 },
  },
  {
    id: 'writing',
    label: 'Writing & Content',
    description: 'Clear prose from solid sources.',
    dimensionMultiplier: { writing: 1.5 },
    roleImportance: { ...BASE, writing: 5, research: 4, design: 2, coding: 2, complex: 1, architecture: 2, mechanical: 2 },
    effortShift: { writing: 1 },
  },
]

export const GOAL_BY_ID = Object.fromEntries(GOALS.map((g) => [g.id, g])) as Record<GoalId, GoalProfile>

const LOWER_EFFORT: RoleId[] = ['orchestrator', 'research', 'coding', 'design', 'writing']

/** Nothing tops up an empty quota here, so lighter models at a lower effort make it last, whatever the goal. */
const FREE_ONLY = Object.fromEntries(GOALS.map((g) => [g.id, {
  ...g,
  dimensionMultiplier: { ...g.dimensionMultiplier, speed: 1.5 },
  effortShift: { ...g.effortShift, ...Object.fromEntries(LOWER_EFFORT.map((role) => [role, (g.effortShift[role] ?? 0) - 1])) },
}])) as Record<GoalId, GoalProfile>

/** The goal as the engine applies it under a budget. */
export const goalProfile = (goal: GoalId, budget: BudgetMode): GoalProfile => (budget === 'free-only' ? FREE_ONLY : GOAL_BY_ID)[goal]
