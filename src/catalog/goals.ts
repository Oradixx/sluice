import type { GoalId, GoalProfile, RoleId } from '../types.ts'

const BASE: Record<RoleId, number> = {
  orchestrator: 3, research: 3, coding: 3, complex: 3, design: 3, architecture: 3, writing: 3, mechanical: 3, review: 3,
}

export const GOALS: GoalProfile[] = [
  {
    id: 'all-round',
    label: 'All-around',
    description: 'A balanced team for mixed work.',
    dimensionMultiplier: {},
    roleImportance: BASE,
    effortShift: {},
  },
  {
    id: 'coding',
    label: 'Coding',
    description: 'Implementation quality and rigorous code review.',
    dimensionMultiplier: { coding: 1.5, agentic: 1.25 },
    roleImportance: { ...BASE, coding: 5, complex: 5, architecture: 4, review: 5, design: 2, writing: 1 },
    effortShift: { coding: 1 },
  },
  {
    id: 'design',
    label: 'Design & UI',
    description: 'Visual quality, UX and frontend execution.',
    dimensionMultiplier: { design: 1.5 },
    roleImportance: { ...BASE, design: 5, coding: 4, writing: 3, complex: 2, research: 2, mechanical: 2 },
    effortShift: {},
  },
  {
    id: 'research',
    label: 'Research & Analysis',
    description: 'Source coverage, synthesis and verification.',
    dimensionMultiplier: { research: 1.5, reasoning: 1.25 },
    roleImportance: { ...BASE, research: 5, writing: 4, architecture: 3, coding: 2, complex: 2, design: 1, mechanical: 2 },
    effortShift: { research: 1 },
  },
  {
    id: 'writing',
    label: 'Writing & Content',
    description: 'Clear prose backed by solid sources.',
    dimensionMultiplier: { writing: 1.5 },
    roleImportance: { ...BASE, writing: 5, research: 4, design: 2, coding: 2, complex: 1, architecture: 2, mechanical: 2 },
    effortShift: { writing: 1 },
  },
  {
    id: 'privacy',
    label: 'Privacy / Local-first',
    description: 'Balanced work where data handling comes first.',
    dimensionMultiplier: {},
    roleImportance: BASE,
    effortShift: {},
    suggested: { privacy: 'no-training' },
  },
  {
    id: 'budget',
    label: 'Budget / Free-first',
    description: 'Favors fast, light models and lower effort.',
    dimensionMultiplier: { speed: 1.5 },
    roleImportance: BASE,
    effortShift: { orchestrator: -1, research: -1, coding: -1, design: -1, writing: -1 },
    suggested: { budget: 'free-only' },
  },
]

export const GOAL_BY_ID = Object.fromEntries(GOALS.map((g) => [g.id, g])) as Record<GoalId, GoalProfile>
