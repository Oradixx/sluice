import { describe, expect, it } from 'vitest'
import { optimize } from '../src/engine/index.ts'
import { select } from './helpers.ts'

/**
 * A routing table that someone wrote by hand and uses every day in T3 Code. Sluice should
 * land close to it. Each difference is listed with its cause: a new one, or one that
 * disappears, fails the test and needs a decision. Do not tune the engine to match.
 */
const TABLE: Record<string, { models: string[]; effort: string }> = {
  orchestrator: { models: ['gemini-4-neon'], effort: 'medium' },
  research: { models: ['gemini-helium', 'claude-haiku-5-5'], effort: 'medium' },
  coding: { models: ['claude-sonnet-5-6', 'gpt-6.2-sol'], effort: 'medium' },
  complex: { models: ['claude-opus-5-6', 'gpt-6.3-astra'], effort: 'high' },
  design: { models: ['gpt-6.3-astra', 'claude-opus-5-6'], effort: 'high' },
  architecture: { models: ['claude-opus-5-6', 'gpt-6.3-astra'], effort: 'high' },
  mechanical: { models: ['deepseek-flash'], effort: 'low' },
}
const PAID = ['google-ai-pro', 'claude-pro']

describe.each([
  {
    name: 'with ChatGPT Plus',
    accessIds: [...PAID, 'chatgpt-plus', 'opencode-free'],
    differences: {
      // As strong as Opus 5.6, cheaper per task, and light on quota by OpenAI's published limits.
      orchestrator: 'gpt-6.3-astra',
      mechanical: 'gemini-helium', // Tied with DeepSeek Flash, and a stronger fit.
    },
  },
  {
    name: 'without ChatGPT Plus',
    accessIds: [...PAID, 'opencode-free'],
    differences: {
      coding: 'gemini-helium', // As useful as Claude Sonnet here, and faster.
      orchestrator: 'claude-opus-5-6',
      mechanical: 'gemini-helium',
    },
  },
])('a real T3 Code routing table, $name', ({ accessIds, differences }) => {
  const plan = optimize(select({ accessIds, privacy: 'no-training', trainingOptOutIds: accessIds }))
  const roles = plan.assignments.filter((a) => TABLE[a.role])

  it('gets the same models, except for the known differences', () => {
    expect(roles).toHaveLength(Object.keys(TABLE).length)
    const others = roles.filter((a) => !TABLE[a.role]!.models.includes(a.primary.modelId))
    expect(Object.fromEntries(others.map((a) => [a.role, a.primary.modelId]))).toEqual(differences)
  })

  it('keeps a model from the table as a backup where it differs', () => {
    for (const a of roles.filter((x) => x.role in differences)) {
      expect(a.fallbacks.some((f) => !f.degraded && TABLE[a.role]!.models.includes(f.route.modelId)), a.role).toBe(true)
    }
  })

  it('uses the same efforts', () => {
    for (const a of roles) expect(a.effort, a.role).toBe(TABLE[a.role]!.effort)
  })

  it('has the work of each family reviewed by a model from the table', () => {
    const reviewers = { google: ['claude-opus-5-6', 'gpt-6.3-astra'], anthropic: ['gpt-6.3-astra', 'gemini-4-neon'], openai: ['claude-opus-5-6'] }
    for (const [family, models] of Object.entries(reviewers)) {
      const review = plan.review.find((r) => r.authorFamily === family)
      if (review) expect(review.reviewers.some((r) => models.includes(r.modelId)), family).toBe(true)
    }
  })
})
