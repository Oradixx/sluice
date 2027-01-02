import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ACCESSES, ACCESS_BY_ID, HARNESSES, MODEL_BY_ID, accessFilter } from '../src/catalog/index.ts'
import { optimize } from '../src/engine/index.ts'
import { buildExportArtifacts } from '../src/exporters/index.ts'
import { simulate } from '../src/simulator/index.ts'
import type { AuthorRoleId, Effort, OrchestrationPlan, UserSelection } from '../src/types.ts'
import { custom, flatRatings, select } from './helpers.ts'

/** One block per finding of the external review of 9a097bc (January 2027). */

const plan = (s: Partial<UserSelection>) => optimize(select(s))
const exported = (s: Partial<UserSelection>) => buildExportArtifacts(plan(s))
const reference = (s: Partial<UserSelection>) => exported(s).files.find((f) => f.path.endsWith('harness.md'))!.content
const primary = (p: OrchestrationPlan, role: string) => p.assignments.find((a) => a.role === role)!.primary
const warning = (p: OrchestrationPlan, code: string) => p.diagnostics.warnings.find((w) => w.code === code)
const WITH_SHELL = HARNESSES.filter((h) => h.hasShell).map((h) => h.id)

describe('1. Vercel Token Pass, whose standard keys move to paid credits', () => {
  it.each(WITH_SHELL)('asks for a restricted key in %s', (harness) => {
    const text = reference({ harness, accessIds: ['vercel-pass', 'claude-pro'] })
    expect(text).toMatch(/\| Vercel Token Pass \|.*"Restrict to Token Pass only"/)
    expect(text).toMatch(/- Vercel Token Pass: A standard key moves to paid credits/)
  })

  it('is cleared for sensitive data only once the user confirms', () => {
    for (const id of ['vercel-pass', 'vercel-pass-plus']) {
      const s = { harness: 'opencode' as const, accessIds: [id] }
      expect(plan(s).protectedLane).toEqual([])
      expect(plan({ ...s, trainingOptOutIds: [id] }).protectedLane.length).toBeGreaterThan(0)
    }
  })
})

describe('2. Command Code, which only refuses to keep data in a session that sets CMD_ZDR', () => {
  it('is never cleared for sensitive data, because the exported command does not set it', () => {
    for (const { id } of ACCESSES.filter((a) => a.providerId === 'commandcode')) {
      const s = { accessIds: [id], trainingOptOutIds: [id] }
      expect(plan(s).protectedLane, id).toEqual([])
      expect(exported(s).instructions.content).toContain('No route is cleared for it. Stop and ask the user.')
    }
  })
})

describe('3. Command Code Go, whose terms forbid scripts and other agents', () => {
  it('is not in the catalog', () => {
    expect(ACCESSES.filter((a) => a.providerId === 'commandcode').map((a) => a.id)).toEqual(['command-goat', 'command-pro', 'command-max-10x', 'command-max-20x'])
  })
})

describe('4. a plan that can spend money once it runs out', () => {
  const MAY_SPEND = [
    'opencode-go', 'opencode-go-plus', 'command-goat', 'command-pro', 'kimi-plus', 'minimax-go', 'x-premium', 'subq-scout', 'vercel-pass', 'devpass-lite',
    'ollama-pro', 'kilo-starter', 'synthetic-standard', 'neuralwatt-basic', 'kimchi-coder', 'nanogpt-pro', 'kiro-pro', 'droid-pro', 'amp-megawatt',
  ]

  it.each(MAY_SPEND)('%s: the setup says so, and where to check it', (id) => {
    const s = { accessIds: [id, 'claude-pro'], pinnedRoutes: { coding: `${id}/${ACCESS_BY_ID.get(id)!.models[0]!.modelId}` } }
    const { label, overflow } = ACCESS_BY_ID.get(id)!
    expect(overflow).toMatch(/Check /)
    expect(reference(s)).toContain(`- ${label}: ${overflow}`)
    expect(exported(s).skill.content).toContain('5. Show the user each line under "Check in your accounts" in `references/harness.md`')
  })

  it('leaves that step out for a plan that stops, or waits', () => {
    for (const id of ['nexus-pro', 'glm-coding-pro', 'step-pro']) {
      const s = { harness: 'opencode' as const, accessIds: [id] }
      expect(exported(s).skill.content).not.toContain('Check in your accounts')
      expect(reference(s)).not.toContain('Check in your accounts')
    }
  })
})

describe('5. DeepSeek on OpenCode Go, which needs a region that is off by default', () => {
  it('is announced in the plan and in the setup, without advice to open the region', () => {
    for (const id of ['opencode-go', 'opencode-go-plus']) {
      const s = { harness: 'opencode' as const, accessIds: [id] }
      const p = plan(s)
      const w = warning(p, 'MODEL_CONDITION')!
      expect(w.severity).toBe('warning')
      for (const a of p.assignments) if (a.primary.modelId === 'deepseek-flash') expect(w.roles).toContain(a.role)
      expect(w.message).toContain('"Global" region')
      expect(w.remedy).toContain('pin another model')
      expect(reference(s)).toMatch(/- DeepSeek V4\.1 Flash via OpenCode Go( Plus)?: .*"Global" region/)
      expect(JSON.parse(exported(s).json.content).warnings).toContainEqual(expect.objectContaining({ code: 'MODEL_CONDITION' }))
    }
    expect(warning(plan({ harness: 'opencode', accessIds: ['opencode-go'] }), 'MODEL_CONDITION')!.roles).toContain('orchestrator')
    // The same model elsewhere has no such condition.
    expect(warning(plan({ harness: 'opencode', accessIds: ['deepseek-api'] }), 'MODEL_CONDITION')).toBeUndefined()
  })
})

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

  it('is recognised with the effort that OpenCode writes after the ID', () => {
    const agent = exported({ harness: 'opencode', accessIds: ['claude-pro'], pinnedRoutes: { coding: 'claude-pro/claude-sonnet-5-6' } }).files.find((f) => f.path.endsWith('sluice-coding.md'))!
    const id = /^model: "([^"]+#[a-z]+)"$/m.exec(agent.content)![1]!
    const p = plan({ harness: 'opencode', accessIds: ['claude-pro'], customModels: [custom({ id, kind: 'subscription', family: 'other' })] })
    expect(p.reviewCandidates.find((r) => r.accessId === `custom:${id}`)).toMatchObject({ family: 'anthropic', pool: 'claude-pro', nativeId: id })
    for (const { authorFamily, reviewers, independent } of p.review) {
      if (independent) for (const r of reviewers) expect(r.family).not.toBe(authorFamily)
    }
  })

  it('depends on the same gateway, even when its plan is not known', () => {
    const gatewayOf = (id: string, accessIds: string[], over = {}) =>
      plan({ accessIds, customModels: [custom({ id, kind: 'subscription', ...over })] }).reviewCandidates.find((r) => r.accessId === `custom:${id}`)!.gateway
    expect(gatewayOf('opencode-go/glm-5.4', ['opencode-go-plus'])).toBe('opencode')
    expect(gatewayOf('opencode-go/glm-5.4', ['claude-pro'])).toBe('opencode')
    // Several gateways and the lab itself serve this ID.
    expect(gatewayOf('glm-5.4', ['claude-pro'])).toBeUndefined()
    expect(gatewayOf('glm-5.4', ['claude-pro'], { kind: 'local' })).toBeUndefined()
    expect(gatewayOf('acme/model-1', ['claude-pro'])).toBeUndefined()

    // OpenCode sends this ID to Z.ai itself. Elsewhere, it is the name that Vercel uses.
    const zai = { kind: 'api' as const }
    expect(gatewayOf('zai/glm-5.4#high', ['vercel-pass'], zai)).toBeUndefined()
    const inOpenCode = plan({ harness: 'opencode', accessIds: ['vercel-pass'], customModels: [custom({ id: 'zai/glm-5.4', ...zai })] })
    expect(inOpenCode.reviewCandidates.find((r) => r.accessId === 'custom:zai/glm-5.4')).toMatchObject({ family: 'zai', pool: 'zai-api' })
    expect(inOpenCode.reviewCandidates.find((r) => r.accessId === 'custom:zai/glm-5.4')!.gateway).toBeUndefined()
    expect(gatewayOf('zai/glm-5.4', ['vercel-pass'], { kind: 'subscription' })).toBe('vercel')

    const pin = `custom:${hy4.id}/custom:${hy4.id}`
    const { instructions, json } = exported({ harness: 'opencode', accessIds: ['opencode-go', 'claude-pro'], customModels: [hy4], pinnedRoutes: { mechanical: pin } })
    expect(instructions.content).toMatch(/OpenCode Free.* depend on OpenCode\. If it is down, skip them all\./)
    expect(JSON.parse(json.content).roles.find((r: { role: string }) => r.role === 'mechanical').primary.gateway).toBe('opencode')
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

describe('10. the effort levels that Droid accepts', () => {
  /** https://docs.factory.com/models, read on 2027-01-02. Levels that Sluice never asks for are left out. */
  const upTo = (last: Effort): Effort[] => (['low', 'medium', 'high', 'max'] as const).slice(0, last === 'max' ? 4 : 3)
  const LEVELS: Record<string, Effort[]> = {
    'claude-fable-5-2': upTo('max'), 'claude-opus-5-6': upTo('max'), 'claude-sonnet-5-6': upTo('max'), 'claude-haiku-5-5': upTo('max'),
    'gpt-6.3-astra': upTo('max'), 'gpt-6.2-sol': upTo('max'), 'gpt-6.1-terra': upTo('max'), 'gpt-6-luna': upTo('max'),
    'gemini-helium': upTo('high'), 'gemini-4-neon': upTo('high'), 'gemini-4-hydrogen': upTo('high'), 'gemini-4-carbon': upTo('high'), 'grok-4.7': upTo('high'),
    'mistral-5-flash': ['low', 'high', 'max'], 'mistral-5-nano': ['low', 'high', 'max'], 'mistral-large-4-0': ['high'],
    'glm-5.4': ['low', 'high', 'max'], 'glm-5.3-flash': ['low', 'high', 'max'], 'kimi-k3.1-pro': ['low', 'high', 'max'], 'deepseek-flash': ['low', 'high', 'max'],
    'minimax-m3.1-flash': upTo('max'), 'ergo-1.0': upTo('max'),
  }

  it('are the only ones an export can ask for', () => {
    const { models } = ACCESS_BY_ID.get('droid-pro')!
    expect(models.map((m) => m.modelId).sort()).toEqual(Object.keys(LEVELS).sort())
    for (const { modelId, fixedEffort } of models) {
      const asked = fixedEffort ? [] : MODEL_BY_ID.get(modelId)!.efforts
      expect(asked.filter((e) => !LEVELS[modelId]!.includes(e)), modelId).toEqual([])
    }
  })

  it('leave Mistral Large 4 at its default', () => {
    const { json, instructions } = exported({ accessIds: ['droid-pro', 'claude-pro'], pinnedRoutes: { coding: 'droid-pro/mistral-large-4-0' } })
    const coding = JSON.parse(json.content).roles.find((r: { role: string }) => r.role === 'coding').primary
    expect(coding).toMatchObject({ model: 'mistral-large-4', effort: 'default' })
    expect(instructions.content).toMatch(/`mistral-large-4` with Droid CLI via Factory Droid Pro \| default \|/)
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

describe('14. a backup reviewer that takes another effort than the usual one', () => {
  it('has its own effort in the table', () => {
    const { instructions, json } = exported({ accessIds: ['claude-pro', 'opencode-go', 'mimo-lite'], harness: 'claude-code' })
    type Reviewer = { model: string; effort: string }
    const rows: { reviewers: Reviewer[] }[] = JSON.parse(json.content).review
    const differing = rows.filter(({ reviewers: [first, backup] }) => first && backup && first.effort !== backup.effort)
    expect(differing.length).toBeGreaterThan(0)
    const table = instructions.content.split('### Review')[1]!.split('\n').filter((line) => line.startsWith('| ') && line.split('|').length === 6)
    for (const { reviewers: [first, backup] } of rows) {
      if (!first || !backup) continue
      const cells = table.map((line) => line.split('|').map((c) => c.trim())).filter((c) => c[2]!.includes(`\`${first.model}\``) && c[4]!.includes(`\`${backup.model}\``))
      expect(cells.length).toBeGreaterThan(0)
      for (const c of cells) expect(/\((?:default|`(?:\w+: )?\w+`)/.test(c[4]!), c[4]).toBe(first.effort !== backup.effort)
    }
  })
})

describe('15. a review when the listed reviewers are out', () => {
  // Good enough for mechanical work, but a review needs 64,000 tokens.
  const small = custom({ id: 'acme/small', family: 'anthropic', kind: 'local', contextTokens: 32_768, capabilities: flatRatings(5) })
  const selection: Partial<UserSelection> = { accessIds: ['claude-pro', 'chatgpt-plus'], pinnedRoutes: { mechanical: 'chatgpt-plus/gpt-6-luna' } }
  const out = { quotaExhausted: true, reviewRequested: true }

  it('goes to the user when the context of the author is too short', () => {
    const p = plan({ ...selection, customModels: [small] })
    const run = simulate(p, '', out, 'mechanical')
    expect(run.author!.modelId).toBe('custom:acme/small')
    expect(run).toMatchObject({ status: 'completed', reviewer: null, independentReview: false })
    expect(run.steps.at(-1)).toMatchObject({ kind: 'return', title: 'You review the result' })
    // With a listed reviewer, nothing changes for that author.
    expect(simulate(p, '', { primaryUnavailable: true, reviewRequested: true }, 'mechanical').reviewer?.family).toBe('openai')
    expect(buildExportArtifacts(p).instructions.content).toMatch(/^If no listed reviewer is available, [^.]*; for work by [^,.]*`acme\/small` via Custom model, whose context is too short for that, ask the user to review instead\.$/m)
  })

  it('goes to the author model when its context is long enough', () => {
    const p = plan({ ...selection, customModels: [{ ...small, contextTokens: 131_072 }] })
    const run = simulate(p, '', out, 'mechanical')
    expect(run.author!.modelId).toBe('custom:acme/small')
    expect(run.reviewer).not.toBeNull()
    expect(buildExportArtifacts(p).instructions.content).not.toContain('too short')
  })

  it('has the same conditions for a backup of the same family', () => {
    const { content } = exported({ accessIds: ['claude-pro'] }).instructions
    const cells = content.split('\n').find((line) => line.startsWith('| Anthropic | '))!.split('|').map((c) => c.trim())
    expect(cells[2]).toMatch(/\(same family: use a fresh context, then ask the user to check\)$/)
    expect(cells[4]).toMatch(/^`.*same family: use a fresh context, then ask the user to check/)
  })
})
