import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ACCESSES, ACCESS_BY_ID, HARNESSES, accessFilter } from '../src/catalog/index.ts'
import { optimize } from '../src/engine/index.ts'
import { buildExportArtifacts } from '../src/exporters/index.ts'
import { simulate } from '../src/simulator/index.ts'
import type { AuthorRoleId, OrchestrationPlan, UserSelection } from '../src/types.ts'
import { custom, select } from './helpers.ts'

/** One block per finding of the external review of 9a097bc (January 2027). */

const plan = (s: Partial<UserSelection>) => optimize(select(s))
const exported = (s: Partial<UserSelection>) => buildExportArtifacts(plan(s))
const primary = (p: OrchestrationPlan, role: string) => p.assignments.find((a) => a.role === role)!.primary
const warning = (p: OrchestrationPlan, code: string) => p.diagnostics.warnings.find((w) => w.code === code)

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

describe('7. a custom model with the ID of a catalog route', () => {
  const hy4 = custom({ id: 'opencode/hy4-flash-free', kind: 'free', contextTokens: 1_000_000 })

  it('takes its family and its quota, so it never reviews its own work', () => {
    const p = plan({ accessIds: ['opencode-free'], customModels: [hy4], pinnedRoutes: { coding: 'custom:opencode/hy4-flash-free/custom:opencode/hy4-flash-free' } })
    expect(primary(p, 'coding')).toMatchObject({ accessId: 'custom:opencode/hy4-flash-free', family: 'tencent', pool: 'opencode-free' })
    for (const { authorFamily, reviewers, independent } of p.review) {
      if (independent) for (const r of reviewers) expect(r.family).not.toBe(authorFamily)
    }
    expect(p.review.find((r) => r.authorFamily === 'tencent')!.reviewers.map((r) => r.modelId)).toEqual(['deepseek-flash'])
    // One empty quota stops both, so neither backs up the other.
    for (const a of p.assignments) for (const f of a.fallbacks) if (f.route.pool === a.primary.pool) expect(f.sameQuota).toBe(true)
  })

  it('uses the quota of an access that the user owns, and never guesses one', () => {
    const poolOf = (id: string, accessIds: string[], over = {}) => plan({ accessIds, customModels: [custom({ id, kind: 'subscription', ...over })] }).reviewCandidates.find((r) => r.accessId === `custom:${id}`)!.pool
    expect(poolOf('opencode-go/glm-5.4', ['opencode-go-plus'])).toBe('opencode-go-plus')
    expect(poolOf('openrouter/z-ai/glm-5.4', ['claude-pro'])).toBe('openrouter')
    // Two plans serve this ID, and the user owns neither.
    expect(poolOf('opencode-go/glm-5.4', ['claude-pro'])).toBe('custom:opencode-go/glm-5.4')
    expect(poolOf('glm-5.4', ['glm-coding-pro'], { kind: 'local' })).toBe('local')
    expect(poolOf('acme/model-1', ['claude-pro'])).toBe('custom:acme/model-1')
  })
})

describe('8. a plan that pays per use from the start', () => {
  it('says so in every budget, unless the user only has APIs', () => {
    const s = { harness: 'opencode' as const, budget: 'performance' as const }
    const p = plan({ ...s, accessIds: ['copilot-pro', 'openrouter'] })
    expect(primary(p, 'orchestrator').accessId).toBe('openrouter')
    expect(warning(p, 'PAID_PRIMARY')!.roles).toContain('orchestrator')
    expect(buildExportArtifacts(p).instructions.content).toMatch(/- Pay-per-use from the start: .*Orchestrator.* Tell the user before the first use\./)
    expect(warning(plan({ ...s, accessIds: ['openrouter', 'openai-api'] }), 'PAID_PRIMARY')).toBeUndefined()
  })
})

describe('9. a brief that contains shell syntax', () => {
  it('reaches every command-line agent as it was written', () => {
    const brief = 'Keep `id` and $(echo injected) as they are, "quotes", $HOME and it\'s done.'
    const file = join(mkdtempSync(join(tmpdir(), 'sluice-')), 'brief.md')
    writeFileSync(file, brief)
    const commands = new Set<string>()
    for (const { id } of ACCESSES) {
      for (const harness of ['cursor', 'claude-code'] as const) {
        const { content } = exported({ harness, accessIds: [id, 'claude-pro'] }).instructions
        if (content.includes('### Commands')) expect(content).toContain('`<brief>` is a temporary file')
        for (const [, command] of content.matchAll(/^- [\w ]+ CLI: `([^`]+)`/gm)) commands.add(command!)
      }
    }
    expect(commands.size).toBeGreaterThanOrEqual(10)
    for (const command of commands) {
      // The shell parses the real command, and prints the arguments instead of starting the agent.
      const script = command.replace(/^\S+/, "printf '%s\\n'").replace('<model>', 'model').replace('<effort>', 'high').replace('<brief>', file)
      expect(execFileSync('sh', ['-c', script], { encoding: 'utf8' }).split('\n'), command).toContain(brief)
    }
  })
})

describe('11. two models that only their price tells apart', () => {
  it('go to the better proven one, except for mechanical work', () => {
    for (const id of ['mistral-vibe-pro', 'mistral-vibe-max', 'mistral-api']) {
      for (const s of [{ goal: 'coding' }, { budget: 'performance' }, { goal: 'coding', budget: 'free-only' }] satisfies Partial<UserSelection>[]) {
        if (id === 'mistral-api' && 'budget' in s && s.budget === 'free-only') continue
        const p = plan({ harness: 'opencode', accessIds: [id], ...s })
        expect(primary(p, 'coding').modelId, `${id} ${JSON.stringify(s)}`).toBe('mistral-5-flash')
        expect(primary(p, 'mechanical').modelId).toBe('mistral-5-nano')
      }
    }
  })

  it('never add a bill for that', () => {
    const p = plan({ harness: 'opencode', goal: 'coding', accessIds: ['mistral-api', 'glm-coding-lite', 'command-max-20x'] })
    expect(ACCESS_BY_ID.get(primary(p, 'orchestrator').accessId)!.kind).toBe('subscription')
  })
})

describe('12. the search of the stack', () => {
  const found = (query: string) => ACCESSES.filter(accessFilter(query)).map((a) => a.id)

  it('finds an access by any model ID that an export writes for it', () => {
    expect(found('deepseek-v4.1-flash-free')).toEqual(['opencode-free'])
    expect(found('claude-opus-5.6')).toEqual(expect.arrayContaining(['copilot-pro-plus', 'openrouter', 'vercel-gateway']))
    expect(found('opencode-go/deepseek-v4.1-flash')).toEqual(['opencode-go', 'opencode-go-plus'])
    for (const harness of ['opencode', 'cursor'] as const) {
      for (const { id } of ACCESSES) {
        const lane: { model: string }[] = JSON.parse(exported({ harness, accessIds: [id] }).json.content).roles.map((r: { primary: unknown }) => r.primary)
        for (const { model } of lane) expect(found(model), model).toContain(id)
      }
    }
  })

  it('does not take the lab in an ID for a provider', () => {
    expect(found('google')).not.toContain('openrouter')
    expect(found('google')).toContain('google-ai-pro')
  })
})

describe('13. the gateway behind a route', () => {
  it('is in the JSON, with the rule that the Markdown gives', () => {
    const { json, instructions } = exported({ harness: 'opencode', accessIds: ['opencode-go', 'opencode-free', 'claude-pro'] })
    expect(instructions.content).toMatch(/depend on OpenCode\. If it is down, skip them all\./)
    const data = JSON.parse(json.content)
    expect(data.rules.onGatewayDown).toBe('skip-every-route-of-that-gateway')
    const routes: { access: string; gateway?: string }[] = [
      ...data.roles.flatMap((r: { primary: unknown; fallbacks: unknown[] }) => [r.primary, ...r.fallbacks]),
      ...data.review.flatMap((r: { reviewers: unknown[] }) => r.reviewers), ...data.protectedLane,
    ]
    expect(new Set(routes.map((r) => r.access))).toEqual(new Set(['opencode-go', 'opencode-free', 'claude-pro']))
    for (const r of routes) expect(r.gateway, r.access).toBe(r.access === 'claude-pro' ? undefined : 'opencode')
  })
})
