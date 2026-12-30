import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { ACCESS_BY_ID, HARNESSES, PRESETS, ROLE_BY_ID } from '../src/catalog/index.ts'
import { optimize } from '../src/engine/index.ts'
import { buildExportArtifacts } from '../src/exporters/index.ts'
import { SAMPLE_TASKS, classifyTask, mentionsSensitiveData, simulate } from '../src/simulator/index.ts'
import { decodeSelection, encodeSelection } from '../src/state/index.ts'
import type { HarnessId, OrchestrationPlan, UserSelection } from '../src/types.ts'
import { custom, flatRatings, select } from './helpers.ts'

/** One block per finding of the December 2026 audit of eb268cf. */

const plan = (s: Partial<UserSelection>) => optimize(select(s))
const exported = (s: Partial<UserSelection>) => buildExportArtifacts(plan(s))
const warning = (p: OrchestrationPlan, code: string) => p.diagnostics.warnings.find((w) => w.code === code)
const primary = (p: OrchestrationPlan, role: string) => p.assignments.find((a) => a.role === role)!.primary
const COMPLEX = SAMPLE_TASKS[0]!.text
const LOCAL = PRESETS.find((p) => p.id === 'local-only')!.selection

describe('a preview model that may train on data', () => {
  it.each(['mistral-api', 'mistral-vibe-pro'])('is never cleared through %s, even after an opt-out', (id) => {
    const s = { harness: 'opencode' as const, accessIds: [id, 'local-qwen4'], trainingOptOutIds: [id] }
    for (const p of [plan(s), plan({ ...s, privacy: 'no-training' })]) {
      expect(p.protectedLane.map((r) => r.modelId)).not.toContain('mistral-5-flash')
      expect(p.protectedLane.map((r) => r.modelId)).toContain('mistral-large-4-0')
    }
    const strict = plan({ ...s, privacy: 'no-training' })
    const used = strict.assignments.flatMap((a) => [a.primary, ...a.fallbacks.map((f) => f.route), ...a.alternatives.map((x) => x.route)])
    expect(used.map((r) => r.modelId)).not.toContain('mistral-5-flash')
  })

  it('is named in the training settings to check', () => {
    const reference = exported({ accessIds: ['mistral-api', 'claude-pro'] }).files.find((f) => f.path.endsWith('harness.md'))!.content
    expect(reference).toContain('- Mistral 5 Flash through Mistral API: a preview that may train on your data')
  })
})

describe('a harness that sends every request through its own servers', () => {
  it('cannot run a local-only plan', () => {
    const p = optimize({ ...LOCAL, harness: 'cursor' })
    expect(p.uncovered.map((u) => u.role)).toEqual(['orchestrator'])
    expect(p.diagnostics.status).toBe('draft')
    expect(warning(p, 'ROLE_UNCOVERED')!.remedy).toBe('Cursor sends every request through its own servers. Choose another harness.')
    expect(optimize(LOCAL).diagnostics.status).toBe('ready')
  })

  it('clears nothing for sensitive data, in the export and in the simulator', () => {
    const accessIds = ['claude-max', 'openai-api']
    const p = plan({ harness: 'cursor', accessIds, trainingOptOutIds: accessIds })
    expect(p.protectedLane).toEqual([])
    expect(warning(p, 'CLOUD_SESSION')).toBeTruthy()
    expect(simulate(p, COMPLEX, { sensitiveInput: true }).status).toBe('blocked')
    expect(buildExportArtifacts(p).instructions.content).toContain('No route is cleared for it.')
  })

  it('keeps its own confirmation out of share links, and drops it with the harness', () => {
    const s = select({ harness: 'cursor', privacy: 'no-training', trainingOptOutIds: ['cursor'] })
    expect(optimize(s).selection.trainingOptOutIds).toEqual(['cursor'])
    expect(decodeSelection(encodeSelection(s))!.trainingOptOutIds).toEqual([])
    expect(optimize({ ...s, harness: 'claude-code' }).selection.trainingOptOutIds).toEqual([])
  })
})

describe('two accesses behind one sign-in', () => {
  const pairs: [HarnessId, string[], string][] = [
    ['opencode', ['chatgpt-plus', 'openai-api'], 'OpenCode'],
    ['claude-code', ['claude-pro', 'anthropic-api'], 'Claude Code'],
    ['claude-code', ['claude-pro', 'chatgpt-plus', 'openai-api'], 'Codex CLI'],
  ]

  it.each(pairs)('are told apart in %s with %s', (harness, accessIds, tool) => {
    const p = plan({ harness, accessIds, requireIndependentReview: false })
    expect(warning(p, 'SHARED_SIGN_IN')).toMatchObject({ severity: 'warning', message: expect.stringContaining(`share one sign-in in ${tool}`) })
    const { instructions, files } = buildExportArtifacts(p)
    expect(instructions.content).toMatch(new RegExp(`- ${tool} holds one sign-in at a time, for .+\\. Before any work on .+ API, stop and ask the user to switch it\\.`))
    // Same model and same effort in two agent files: only the description can warn the agent.
    for (const f of files.filter((x) => x.path.includes('/agents/'))) {
      expect(/Needs the .+ API sign-in/.test(f.content), f.path).toBe(/Runs via (OpenAI|Anthropic) API/.test(f.content))
    }
  })

  it('block deployment when the plan needs both at once', () => {
    const p = plan({ harness: 'claude-code', accessIds: ['claude-pro', 'chatgpt-plus', 'openai-api'], pinnedRoutes: { coding: 'chatgpt-plus/gpt-6.2-sol', design: 'openai-api/gpt-6.3-astra' } })
    expect(warning(p, 'SHARED_SIGN_IN')!.severity).toBe('critical')
    expect(plan({ ...p.selection, harness: 't3-code' }).diagnostics.warnings.find((w) => w.code === 'SHARED_SIGN_IN')!.severity).toBe('warning')
  })

  it('clear neither for sensitive data while one of them may train', () => {
    for (const { id: harness } of HARNESSES.filter((h) => !['generic', 'cursor'].includes(h.id))) {
      const s = { harness, accessIds: ['chatgpt-plus', 'openai-api'] }
      expect(plan(s).protectedLane, harness).toEqual([])
      expect(new Set(plan({ ...s, trainingOptOutIds: ['chatgpt-plus'] }).protectedLane.map((r) => r.accessId)), harness).toEqual(new Set(s.accessIds))
    }
  })

  it('name the account to avoid when "no training" rules one out', () => {
    const p = plan({ harness: 'claude-code', accessIds: ['anthropic-api', 'chatgpt-plus', 'openai-api'], privacy: 'no-training' })
    expect(p.assignments.every((a) => a.primary.accessId !== 'chatgpt-plus')).toBe(true)
    expect(warning(p, 'SHARED_SIGN_IN')!.remedy).toBe('Sign in with OpenAI API before you start. ChatGPT Plus may train on your data.')
    expect(buildExportArtifacts(p).instructions.content).toContain('- Codex CLI holds one sign-in at a time, for OpenAI API. Never use it with ChatGPT Plus, which may train on the data.')
  })

  it('leaves separate providers alone', () => {
    expect(warning(plan({ harness: 'opencode', accessIds: ['claude-pro', 'openai-api', 'gemini-api'] }), 'SHARED_SIGN_IN')).toBeUndefined()
    expect(warning(optimize(LOCAL), 'SHARED_SIGN_IN')).toBeUndefined()
  })
})

describe('quotas', () => {
  it('follow the limits that OpenAI publishes', () => {
    const drain = (id: string) => ACCESS_BY_ID.get('chatgpt-plus')!.models.find((m) => m.modelId === id)!.drain
    // Middle of 18-150, 17-180, 35-285 and 350-3,000 messages per 5 hours.
    const messages = { 'gpt-6.3-astra': 84, 'gpt-6.2-sol': 98.5, 'gpt-6.1-terra': 160, 'gpt-6-luna': 1675 }
    for (const [id, n] of Object.entries(messages)) expect(drain(id), id).toBe(Math.round((drain('gpt-6.2-sol') * 98.5) / n))
  })

  it('count the reviews', () => {
    const p = optimize(PRESETS.find((x) => x.id === 'balanced-team')!.selection)
    const drainOf = (r: { accessId: string; modelId: string }) => ACCESS_BY_ID.get(r.accessId)!.models.find((m) => m.modelId === r.modelId)!.drain
    const written = p.assignments.filter((a) => a.primary.pool === 'claude-pro').reduce((sum, a) => sum + ROLE_BY_ID[a.role].volume * drainOf(a.primary), 0)
    expect(written).toBeLessThanOrEqual(ACCESS_BY_ID.get('claude-pro')!.capacity!)
    expect(warning(p, 'POOL_OVERCOMMITTED')).toMatchObject({ roles: expect.arrayContaining(['review']), message: expect.stringContaining('Claude Pro') })
  })
})

describe('pay-per-use access', () => {
  it('never disqualifies an included route by raising the bar', () => {
    const s = { harness: 'opencode' as const, goal: 'coding' as const }
    const p = plan({ ...s, accessIds: ['copilot-pro', 'openai-api'] })
    for (const role of ['complex', 'architecture']) expect(primary(p, role).accessId, role).toBe('copilot-pro')
    // The paid flagship is still offered, and still wins when the user asks for performance.
    expect(p.assignments.find((a) => a.role === 'complex')!.fallbacks[0]).toMatchObject({ route: { accessId: 'openai-api' }, askFirst: true })
    expect(primary(plan({ ...s, budget: 'performance', accessIds: ['copilot-pro', 'openai-api'] }), 'complex').accessId).toBe('openai-api')
  })

  it('is announced when the plan uses it from the start', () => {
    const paid = plan({ accessIds: ['antigravity-free', 'anthropic-api'] })
    expect(warning(paid, 'PAID_PRIMARY')!.roles).toContain('complex')
    expect(buildExportArtifacts(paid).instructions.content).toMatch(/- Pay-per-use from the start: .*Complex coding.* Tell the user before the first use\./)
    for (const s of [{ accessIds: ['anthropic-api', 'openai-api'] }, { accessIds: ['claude-max', 'chatgpt-pro'] }]) expect(warning(plan(s), 'PAID_PRIMARY')).toBeUndefined()
  })
})

describe('an outage of one model', () => {
  it('is covered inside the same subscription, which does not count as a backup quota', () => {
    const p = plan({ harness: 'claude-code', accessIds: ['claude-pro'] })
    for (const a of p.assignments) {
      expect(a.fallbacks, a.role).toHaveLength(1)
      expect(a.fallbacks[0], a.role).toMatchObject({ sameQuota: true, route: { pool: 'claude-pro' } })
      expect(a.fallbacks[0]!.route.id).not.toBe(a.primary.id)
    }
    expect(p.diagnostics.fallbackCoverage.count).toBe(0)
    expect(warning(p, 'NO_FALLBACK')!.roles).toHaveLength(8)
    expect(buildExportArtifacts(p).instructions.content).toContain('(same quota: only if the model itself is down)')
  })

  it('never blocks a task that the sensitive scenario, which is stricter, lets through', () => {
    for (const { id: harness } of HARNESSES) {
      for (const accessIds of [['claude-pro', 'chatgpt-plus'], ['claude-max', 'google-ai-pro'], ['copilot-pro', 'claude-pro'], ['local-qwen4', 'local-muse-glimmer']]) {
        const p = plan({ harness, accessIds, trainingOptOutIds: accessIds })
        for (const { id, text } of SAMPLE_TASKS) {
          const strict = simulate(p, text, { primaryUnavailable: true, sensitiveInput: true }).status
          if (strict === 'completed') expect(simulate(p, text, { primaryUnavailable: true }).status, `${harness} ${accessIds} ${id}`).toBe('completed')
        }
      }
    }
  })
})

describe('the task simulator', () => {
  it.each([
    ['Fix an API endpoint bug caused by a race condition', 'complex'],
    ['Fix an API endpoint bug with unknown root cause', 'complex'],
    ['Renaming all variables', 'mechanical'],
    ['Write a function that parses CSV files', 'coding'],
    ['Fix a typo in the README', 'mechanical'],
  ])('lets the strongest clue win: %s', (text, role) => {
    expect(classifyTask(text).role).toBe(role)
  })

  it('says that the real agent decides for itself when no keyword matches', () => {
    expect(simulate(plan({}), 'Corrige la fuite').steps[0]!.detail).toContain('Your agent reads the routing table itself')
  })

  it('notices a task that says it holds sensitive data', () => {
    for (const text of ['Here is my .env', 'Rotate the API key sk_live_123', 'Analyze this customer data', 'Confidential: fix the report']) expect(mentionsSensitiveData(text), text).toBe(true)
    for (const text of [...SAMPLE_TASKS.map((t) => t.text), 'Read process.env.PORT', 'Find where the token is validated', 'Add a password reset page']) expect(mentionsSensitiveData(text), text).toBe(false)
  })
})

describe('installation', () => {
  it('keeps the AGENTS.md rules that a new CLAUDE.md would hide', () => {
    const guide = (s: Partial<UserSelection>) => exported(s).files.find((f) => f.path === 'INSTALL.md')!.content
    for (const text of [guide({ harness: 'claude-code' }), exported({ harness: 'claude-code' }).skill.content]) expect(text).toContain('put `@AGENTS.md` on the first line')
    expect(guide({ harness: 'opencode' })).not.toContain('@AGENTS.md')
  })

  it('checks the routes that only sensitive work uses', () => {
    const { skill, files } = exported({ accessIds: ['claude-pro', 'chatgpt-plus', 'google-ai-pro', 'local-qwen4', 'local-muse-glimmer'] })
    expect(skill.content).toContain('under `roles`, `review` and `protectedLane`')
    expect(files.find((f) => f.path.endsWith('harness.md'))!.content).toContain('qwen4:35b-a3b')
  })

  it('deploys only after the tests', () => {
    const steps = [...readFileSync('.github/workflows/deploy.yml', 'utf8').matchAll(/- run: (.+)/g)].map((m) => m[1])
    expect(steps.indexOf('npm test')).toBeGreaterThan(-1)
    expect(steps.indexOf('npm test')).toBeLessThan(steps.indexOf('npm run build'))
  })
})

describe('share links', () => {
  const free = custom({ id: 'openai/gpt-6.3-astra', kind: 'free', capabilities: flatRatings(5) })

  it('cannot declare a paid model free for someone else', () => {
    const decoded = decodeSelection(encodeSelection(select({ harness: 'opencode', budget: 'free-only', accessIds: ['opencode-free'], customModels: [free] })))!
    expect(decoded.customModels[0]!.kind).toBe('api')
    expect(optimize(decoded).assignments.every((a) => a.primary.accessId === 'opencode-free')).toBe(true)
  })

  it('forget a deleted custom model, even when it was pinned', () => {
    const id = 'custom:acme/private/custom:acme/private'
    const hash = encodeSelection(select({ pinnedRoutes: { coding: id, writing: 'claude-pro/claude-opus-5-5' } }))
    expect(decodeSelection(hash)!.pinnedRoutes).toEqual({ writing: 'claude-pro/claude-opus-5-5' })
    expect(atob(hash.split('=1.')[1]!.replace(/-/g, '+').replace(/_/g, '/'))).not.toContain('private')
  })

  it('cannot carry a model ID that a command line would read as an option', () => {
    expect(() => encodeSelection(select({ customModels: [custom({ id: '--dangerously-skip-permissions' })] }))).toThrow()
  })
})
