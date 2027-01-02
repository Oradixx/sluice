import { describe, expect, it } from 'vitest'
import { HARNESSES } from '../src/catalog/index.ts'
import { optimize } from '../src/engine/index.ts'
import { buildExportArtifacts } from '../src/exporters/index.ts'
import { simulate } from '../src/simulator/index.ts'
import type { AuthorRoleId, OrchestrationPlan, UserSelection } from '../src/types.ts'
import { select } from './helpers.ts'

/** One block per finding of the external review of 9a097bc (January 2027). */

const plan = (s: Partial<UserSelection>) => optimize(select(s))
const primary = (p: OrchestrationPlan, role: string) => p.assignments.find((a) => a.role === role)!.primary

describe('6. the routes cleared for sensitive data', () => {
  const STACKS: Partial<UserSelection>[] = [
    { accessIds: ['copilot-pro-plus', 'chatgpt-plus'], trainingOptOutIds: ['copilot-pro-plus'] },
    { accessIds: ['claude-max', 'openrouter'], trainingOptOutIds: ['openrouter'] },
    { accessIds: ['opencode-go', 'google-ai-pro', 'local-qwen4'], trainingOptOutIds: ['google-ai-pro'] },
    { accessIds: ['amp-megawatt', 'devpass-pro'], trainingOptOutIds: ['devpass-pro'], budget: 'free-only' },
  ]

  it.each(HARNESSES.map((h) => h.id))('%s: the plan, both files and the preview share one list', (harness) => {
    for (const stack of STACKS) {
      const p = plan({ ...stack, harness })
      const { instructions, json } = buildExportArtifacts(p)
      const named = [.../Use only (.+), for review too/.exec(instructions.content)![1]!.matchAll(/`([^`]+)`(?= (?:with|via) )/g)].map((m) => m[1]!)
      const lane: { model: string; access: string }[] = JSON.parse(json.content).protectedLane
      expect(lane.map((r) => r.model)).toEqual(named)
      expect(lane.map((r) => r.access)).toEqual(p.protectedLane.map((r) => r.accessId))
      const allowed = new Set(p.protectedLane.map((r) => r.id))
      for (const { role } of p.assignments) {
        for (const more of [{}, { primaryUnavailable: true }, { quotaExhausted: true }]) {
          const run = simulate(p, 'Rotate the secrets', { sensitiveInput: true, reviewRequested: true, ...more }, role)
          for (const route of [run.orchestrator, run.author, run.reviewer]) if (route) expect(allowed, `${harness} ${role}`).toContain(route.id)
        }
      }
    }
  })

  it('keep the best route of each role, not only the best reviewers', () => {
    const p = plan({ harness: 'opencode', accessIds: ['copilot-pro-plus', 'chatgpt-plus'], trainingOptOutIds: ['copilot-pro-plus'] })
    const takesOver = (role: AuthorRoleId) => simulate(p, '', { sensitiveInput: true, primaryUnavailable: true }, role).author!.modelId
    expect(primary(p, 'research').modelId).toBe('gemini-helium')
    expect(takesOver('research')).toBe('gemini-4-hydrogen')
    expect(takesOver('mechanical')).toBe('claude-haiku-5-5')
  })
})
