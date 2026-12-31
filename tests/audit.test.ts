import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { ACCESSES, ACCESS_BY_ID, GOALS, HARNESSES, PRESETS, ROLE_BY_ID } from '../src/catalog/index.ts'
import { optimize } from '../src/engine/index.ts'
import { buildExportArtifacts } from '../src/exporters/index.ts'
import { layoutGraph } from '../src/graph/index.ts'
import { SAMPLE_TASKS, classifyTask, simulate } from '../src/simulator/index.ts'
import { decodeSelection, encodeSelection, loadSelection } from '../src/state/index.ts'
import type { HarnessId, OrchestrationPlan, UserSelection } from '../src/types.ts'
import { custom, flatRatings, seeded, select } from './helpers.ts'

/** One block per finding of the December 2026 audit of eb268cf. */

const plan = (s: Partial<UserSelection>) => optimize(select(s))
const exported = (s: Partial<UserSelection>) => buildExportArtifacts(plan(s))
const warning = (p: OrchestrationPlan, code: string) => p.diagnostics.warnings.find((w) => w.code === code)
const primary = (p: OrchestrationPlan, role: string) => p.assignments.find((a) => a.role === role)!.primary
const LOCAL = PRESETS.find((p) => p.id === 'local-only')!.selection

describe('a preview model that may train on data', () => {
  it.each(['mistral-api', 'mistral-vibe-pro'])('stays available through %s, with a note', (id) => {
    const s = { harness: 'opencode' as const, accessIds: [id, 'local-qwen4'], trainingOptOutIds: [id] }
    const strict = plan({ ...s, privacy: 'no-training' })
    expect(strict.protectedLane.map((r) => r.modelId)).toContain('mistral-5-flash')
    expect(strict.assignments.some((a) => a.primary.modelId === 'mistral-5-flash')).toBe(true)
    expect(warning(strict, 'PREVIEW_TRAINING')).toMatchObject({ severity: 'warning', message: expect.stringContaining('even after an opt-out') })
    // Only a user who asked for "no training" needs the warning.
    expect(warning(plan(s), 'PREVIEW_TRAINING')).toBeUndefined()
    const reference = buildExportArtifacts(strict).files.find((f) => f.path.endsWith('harness.md'))!.content
    expect(reference).toContain('Mistral 5 Flash is a public preview')
  })
})

describe('a harness that sends every request through its own servers', () => {
  const accessIds = ['claude-max', 'openai-api']

  it('cannot run a local-only plan, and says why in the draft', () => {
    const p = optimize({ ...LOCAL, harness: 'cursor' })
    expect(p.uncovered.map((u) => u.role)).toEqual(['orchestrator'])
    expect(p.diagnostics.status).toBe('draft')
    expect(buildExportArtifacts(p).instructions.content).toContain('Cursor sends every request through its own servers. Choose another harness.')
    expect(optimize(LOCAL).diagnostics.status).toBe('ready')
  })

  it('is described, without removing any route from the protected ones', () => {
    const s = { accessIds, trainingOptOutIds: accessIds }
    const cursor = plan({ ...s, harness: 'cursor' })
    expect(warning(cursor, 'CLOUD_SESSION')).toMatchObject({ severity: 'info' })
    expect(cursor.protectedLane.map((r) => r.id)).toEqual(plan({ ...s, harness: 'claude-code' }).protectedLane.map((r) => r.id))
  })

  it('runs a model from its own picker', () => {
    const line = (s: Partial<UserSelection>) => exported({ harness: 'cursor', accessIds, ...s }).instructions.content.split('### Before acting')[0]!
    expect(line({})).toContain('In the Cursor model picker, select the closest match to `claude-opus-5-6`')
    expect(line({})).not.toMatch(/Claude Code CLI|Privacy Mode/)
    expect(line({ privacy: 'no-training', trainingOptOutIds: [...accessIds, 'cursor'] })).toContain('Keep Privacy Mode on.')
  })

  it('gives each model of the picker its effort', () => {
    const { content } = exported({ harness: 'cursor', accessIds: ['chatgpt-plus', 'deepseek-api'] }).instructions
    expect(content).toContain('select the closest match to `gpt-6.3-astra` at `medium` effort, or else `gpt-6.2-sol` at `medium`, or else `deepseek/deepseek-flash` at `high`.')
  })

  it('does not count its own session as one of the accounts of the user', () => {
    const p = plan({ harness: 'cursor', goal: 'coding', accessIds: ['claude-pro', 'anthropic-api', 'openai-api'] })
    // The picker reference comes from the API, while every delegated role runs on the plan.
    expect(primary(p, 'orchestrator').accessId).toBe('anthropic-api')
    expect(p.assignments.filter((a) => a.role !== 'orchestrator').every((a) => a.primary.accessId === 'claude-pro')).toBe(true)
    expect(p.diagnostics.status).toBe('ready')
    expect(warning(p, 'PAID_PRIMARY')!.roles).toEqual(['review'])
    expect(buildExportArtifacts(p).instructions.content).not.toContain('Start with Anthropic API')
    const both = { coding: 'claude-pro/claude-sonnet-5-6', design: 'anthropic-api/claude-opus-5-6' }
    expect(warning(plan({ ...p.selection, pinnedRoutes: both }), 'SHARED_SIGN_IN')!.severity).toBe('critical')
  })

  it('keeps its own confirmation out of share links, and drops it with the harness', () => {
    const s = select({ harness: 'cursor', privacy: 'no-training', trainingOptOutIds: ['cursor'] })
    expect(optimize(s).selection.trainingOptOutIds).toEqual(['cursor'])
    expect(decodeSelection(encodeSelection(s))!.trainingOptOutIds).toEqual([])
    expect(optimize({ ...s, harness: 'claude-code' }).selection.trainingOptOutIds).toEqual([])
  })
})

describe('two accesses behind one sign-in', () => {
  const signIns = (p: OrchestrationPlan) => buildExportArtifacts(p).instructions.content.split('\n').filter((l) => /sign-in at a time|separate .+ instances/.test(l))

  it.each<[HarnessId, string[], string, string]>([
    ['opencode', ['chatgpt-plus', 'openai-api'], 'OpenCode', 'ChatGPT Plus and OpenAI API'],
    ['claude-code', ['claude-pro', 'anthropic-api'], 'Claude Code', 'Claude Pro and Anthropic API'],
    ['claude-code', ['claude-pro', 'chatgpt-plus', 'openai-api'], 'Codex CLI', 'ChatGPT Plus and OpenAI API'],
    ['opencode', ['copilot-max', 'copilot-pro'], 'OpenCode', 'GitHub Copilot Max and GitHub Copilot Pro'],
  ])('are told apart in %s with %s, in both directions', (harness, accessIds, tool, names) => {
    const p = plan({ harness, accessIds, requireIndependentReview: false })
    expect(warning(p, 'SHARED_SIGN_IN')).toMatchObject({ severity: 'warning', message: expect.stringContaining(`${names} share one sign-in in ${tool}`) })
    expect(signIns(p)).toEqual([expect.stringContaining(`- ${tool} holds one sign-in at a time. Start with ${names.split(' and ')[0]}. Before you move between ${names}, in either direction, stop`)])
    // Same model and same effort in two agent files: only the description can warn the agent.
    for (const f of buildExportArtifacts(p).files.filter((x) => x.path.includes('/agents/'))) {
      const via = /Runs via ([^.]+)\./.exec(f.content)![1]!
      expect(f.content.includes(`Works only while ${tool} is signed in with ${via}.`), f.path).toBe(names.includes(via))
    }
  })

  it('block deployment when the plan needs both at once, unless each can have its own instance', () => {
    const accessIds = ['claude-pro', 'chatgpt-plus', 'openai-api']
    const pinnedRoutes = { coding: 'chatgpt-plus/gpt-6.2-sol', design: 'openai-api/gpt-6.3-astra' }
    expect(warning(plan({ harness: 'claude-code', accessIds, pinnedRoutes }), 'SHARED_SIGN_IN')!.severity).toBe('critical')
    expect(warning(plan({ harness: 't3-code', accessIds, pinnedRoutes }), 'SHARED_SIGN_IN')!.severity).toBe('warning')
    // T3 Code reaches Copilot through its CLI, which has a single sign-in.
    const copilot = { coding: 'copilot-pro/claude-sonnet-5-6', design: 'copilot-max/claude-sonnet-5-6' }
    expect(warning(plan({ harness: 't3-code', accessIds: ['claude-max', 'copilot-pro', 'copilot-max'], pinnedRoutes: copilot }), 'SHARED_SIGN_IN')!.severity).toBe('critical')
  })

  it('give the real reason why one of them is ruled out', () => {
    const training = plan({ harness: 'claude-code', accessIds: ['anthropic-api', 'chatgpt-plus', 'openai-api'], privacy: 'no-training' })
    expect(warning(training, 'SHARED_SIGN_IN')!.remedy).toBe('Sign in with OpenAI API before you start. ChatGPT Plus may train on your data.')
    expect(signIns(training)).toEqual(['- Codex CLI holds one sign-in at a time. Start with OpenAI API. Never use it with ChatGPT Plus, which may train on the data.'])
    for (const privacy of ['standard', 'no-training'] as const) {
      const billing = plan({ harness: 'opencode', accessIds: ['chatgpt-plus', 'openai-api', 'local-qwen4'], budget: 'free-only', privacy, trainingOptOutIds: ['chatgpt-plus'] })
      expect(signIns(billing), privacy).toEqual(['- OpenCode holds one sign-in at a time. Start with ChatGPT Plus. Never use it with OpenAI API, which bills per use.'])
    }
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
    // Opus reviews what Astra writes on complex and architecture work, which is mostly critical.
    const p = plan({ accessIds: ['claude-pro', 'chatgpt-plus'], pinnedRoutes: { orchestrator: 'claude-pro/claude-opus-5-6', complex: 'chatgpt-plus/gpt-6.3-astra', architecture: 'chatgpt-plus/gpt-6.3-astra', design: 'claude-pro/claude-opus-5-6', coding: 'claude-pro/claude-sonnet-5-6', writing: 'claude-pro/claude-sonnet-5-6', research: 'chatgpt-plus/gpt-6.2-sol', mechanical: 'chatgpt-plus/gpt-6.1-terra' } })
    const drainOf = (r: { accessId: string; modelId: string }) => ACCESS_BY_ID.get(r.accessId)!.models.find((m) => m.modelId === r.modelId)!.drain
    const written = p.assignments.filter((a) => a.primary.pool === 'claude-pro').reduce((sum, a) => sum + ROLE_BY_ID[a.role].volume * drainOf(a.primary), 0)
    expect(written).toBeLessThanOrEqual(ACCESS_BY_ID.get('claude-pro')!.capacity!)
    expect(warning(p, 'POOL_OVERCOMMITTED')).toMatchObject({ roles: expect.arrayContaining(['review']), message: expect.stringContaining('Claude Pro') })
  })

  it('do not count reviews of work that a passing test settles', () => {
    // Opus is the reviewer of Sol and Astra here, but standard coding and design rarely need it.
    expect(warning(optimize(PRESETS.find((x) => x.id === 'balanced-team')!.selection), 'POOL_OVERCOMMITTED')).toBeUndefined()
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
    // A local model costs nothing per task either.
    expect(warning(plan({ harness: 'opencode', accessIds: ['local-qwen4', 'anthropic-api'] }), 'PAID_PRIMARY')!.roles).toContain('coding')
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

  it('goes to a strong model of the same plan before a weak one of another quota', () => {
    const p = plan({ accessIds: ['claude-max', 'local-muse-glimmer'] })
    const complex = p.assignments.find((a) => a.role === 'complex')!
    expect(complex.fallbacks).toMatchObject([
      { sameQuota: true, degraded: false, route: { pool: 'claude-max' } },
      { sameQuota: false, degraded: true, route: { accessId: 'local-muse-glimmer' } },
    ])
    const [sibling, weak] = complex.fallbacks.map((f) => f.route)
    expect(simulate(p, '', { primaryUnavailable: true }, 'complex').author).toEqual(sibling)
    expect(simulate(p, '', { quotaExhausted: true }, 'complex').author).toEqual(weak)
    expect(simulate(p, '', { primaryUnavailable: true, quotaExhausted: true }, 'complex').author).toEqual(weak)
    // The strong model shares the quota, so the role still has no equivalent backup quota.
    expect(warning(p, 'NO_FALLBACK')!.roles).toContain('complex')
    expect(p.diagnostics.fallbackCoverage.missing).toContain('complex')
    const node = layoutGraph(p).nodes.find((n) => n.id === 'fallback:complex')!
    expect(node).toMatchObject({ outageOnly: true, extraCount: 1 })
    expect(layoutGraph(p, simulate(p, '', { quotaExhausted: true }, 'complex')).nodes.find((n) => n.id === 'fallback:complex')).toMatchObject({ route: weak, outageOnly: false })
  })

  it('never lets two weak included backups hide an equivalent paid one', () => {
    const p = plan({ accessIds: ['anthropic-api', 'antigravity-free', 'copilot-pro', 'openai-api'] })
    for (const role of ['complex', 'architecture']) {
      // The included backup still comes first, because it costs nothing more.
      expect(p.assignments.find((a) => a.role === role)!.fallbacks, role).toMatchObject([
        { degraded: true, askFirst: false, sameQuota: false, route: { accessId: 'copilot-pro' } },
        { degraded: false, askFirst: true, sameQuota: false, route: { id: 'openai-api/gpt-6.3-astra' } },
      ])
    }
    expect(warning(p, 'NO_FALLBACK')).toBeUndefined()
    // Nothing to reserve when no stronger route exists elsewhere.
    const none = plan({ accessIds: ['anthropic-api', 'antigravity-free', 'copilot-pro'] })
    expect(none.assignments.find((a) => a.role === 'complex')!.fallbacks.map((f) => f.route.accessId)).toEqual(['anthropic-api', 'copilot-pro', 'antigravity-free'])
    const w = warning(none, 'NO_FALLBACK')!
    expect(w.roles).toContain('complex')
    expect(w.message).toMatch(/^This plan lists no equivalent fallback in another quota for /)
  })

  it('is told apart from an empty quota in the exported files', () => {
    const { files, instructions, json } = exported({ harness: 'claude-code', accessIds: ['claude-max', 'local-muse-glimmer'] })
    const row = instructions.content.split('\n').find((l) => l.includes('`sluice-complex`'))!
    expect(row).toMatch(/`sluice-complex-fallback-1` .*\(same quota: only if the model itself is down\), then .*muse-glimmer.*\(.*weaker\)/)
    const agent = files.find((f) => f.path.endsWith('sluice-complex-fallback-1.md'))!.content
    expect(agent).toContain('Only when the model of `sluice-complex` is down. It shares the same quota, so never use it while that quota is empty.')
    const role = JSON.parse(json.content).roles.find((r: { role: string }) => r.role === 'complex')
    expect(role.fallbacks.map((f: { sameQuota: boolean }) => f.sameQuota)).toEqual([true, false])
  })

  it('adds nothing when another quota has an equivalent model', () => {
    const p = plan({ accessIds: ['claude-max', 'chatgpt-plus'] })
    for (const a of p.assignments.filter((a) => a.fallbacks.some((f) => !f.sameQuota && !f.degraded))) expect(a.fallbacks.some((f) => f.sameQuota), a.role).toBe(false)
    expect(p.assignments.some((a) => a.fallbacks.some((f) => !f.sameQuota && !f.degraded))).toBe(true)
  })

  it('uses the same routes for sensitive work when all of them are cleared', () => {
    const random = seeded(63)
    let compared = 0
    for (let n = 0; n < 400; n++) {
      const accessIds = random.sample(ACCESSES.filter((a) => a.trainsOnData === 'no' || a.trainsOnData === 'opt-out').map((a) => a.id), random.pick([2, 3, 4]))
      const p = plan({ harness: random.pick(HARNESSES).id, goal: random.pick(GOALS).id, accessIds, trainingOptOutIds: accessIds })
      const scenario = { primaryUnavailable: random.chance(0.5), quotaExhausted: random.chance(0.5), reviewRequested: true }
      const { text } = random.pick(SAMPLE_TASKS)
      const usual = simulate(p, text, scenario)
      if (usual.status !== 'completed') continue
      // Sensitive work may also use routes that the plan does not list, which can beat a weak fallback.
      const planned = (role: string, id: string) => p.assignments.some((a) => a.role === role && [a.primary, ...a.alternatives.map((x) => x.route)].some((r) => r.id === id))
      if (!planned('orchestrator', usual.orchestrator!.id) || !planned(usual.classification.role, usual.author!.id)) continue
      const sensitive = simulate(p, text, { ...scenario, sensitiveInput: true })
      expect([sensitive.orchestrator?.id, sensitive.author?.id, sensitive.reviewer?.id], JSON.stringify(p.selection)).toEqual([usual.orchestrator!.id, usual.author!.id, usual.reviewer!.id])
      compared++
    }
    expect(compared).toBeGreaterThan(100)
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
    ['Rename a variable everywhere and fix the typos', 'mechanical'],
    // The exported rules keep questions, ideas and obvious edits with the orchestrator.
    ['Fix a typo in the README', 'orchestrator'],
    ['How does this function work?', 'orchestrator'],
    ['Give me ideas for the checkout UI', 'orchestrator'],
    ['Why is there a race condition here?', 'complex'],
  ])('lets the strongest clue win: %s', (text, role) => {
    expect(classifyTask(text).role).toBe(role)
  })

  it.each(['Back up the production database', 'Prevent data-loss on sync', 'Fix the vulnerabilities in the parser', 'Patch a race-condition'])('sees critical work: %s', (text) => {
    expect(simulate(plan({}), text).reviewNeeded).toBe(true)
  })

  it('follows the type of work that the user chose, whatever the text says', () => {
    const p = plan({})
    for (const { role } of p.assignments) {
      const run = simulate(p, 'Corrige la fuite', {}, role)
      expect(run.classification).toMatchObject({ role, chosen: true, triaged: false })
      expect(run.author, role).toEqual(primary(p, role))
      expect(run.steps[0]!.detail).toContain('You chose this type of work.')
    }
    expect(simulate(p, 'Corrige la fuite').steps[0]!.detail).toContain('Choose the type of work to test a specialist.')
  })
})

describe('installation', () => {
  it('keeps the AGENTS.md rules that a new CLAUDE.md would hide', () => {
    const guide = (s: Partial<UserSelection>) => exported(s).files.find((f) => f.path === 'INSTALL.md')!.content
    expect(guide({ harness: 'claude-code' })).toContain('put `@AGENTS.md` on the first line')
    // In the diff that the user approves, not slipped in afterwards.
    const steps = exported({ harness: 'claude-code' }).skill.content.split(/^## /m)
    expect(steps.filter((x) => x.includes('put `@AGENTS.md` on the first line')).map((x) => x.split('\n')[0])).toEqual(['4. Show the diff and wait for approval'])
    expect(steps.find((x) => x.startsWith('6. '))).toContain('apart from an approved `@AGENTS.md` line')
    expect(guide({ harness: 'opencode' })).not.toContain('@AGENTS.md')
  })

  it('offers to remove the agents of an older plan, never by pattern', () => {
    const step = (content: string, n: number) => content.split(/^## /m).find((x) => x.startsWith(`${n}. `))!
    // The second plan has no native agent left, but the first one installed some.
    for (const s of [{ harness: 'opencode' as const, accessIds: ['chatgpt-plus'] }, { ...LOCAL, accessIds: ['local-qwen4'] }, { harness: 'opencode' as const, accessIds: ['antigravity-free'] }]) {
      const { content } = exported(s).skill
      expect(step(content, 4)).toContain('each `sluice-*.md` file in `.opencode/agents/` that is not in `assets/agents/`')
      expect(step(content, 5)).toContain('only if the user approved it by name in step 4')
    }
    expect(exported({ harness: 't3-code' }).skill.content).not.toContain('sluice-*.md')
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
    const option = custom({ id: '--dangerously-skip-permissions' })
    const hash = encodeSelection(select({ customModels: [option, free] }))
    expect(decodeSelection(hash)!.customModels.map((c) => c.id)).toEqual([free.id])
    // Saved by an older version: only that model goes, not the plan around it.
    const saved = select({ budget: 'performance', accessIds: ['claude-pro'], customModels: [option, free] })
    const store = { getItem: () => JSON.stringify(saved), setItem: () => {}, removeItem: () => {} }
    expect(loadSelection(store)).toEqual({ ...saved, customModels: [free] })
  })
})

describe('a paid backup reviewer', () => {
  it('asks first in the simulator whenever the exported table says so', () => {
    const p = plan({ accessIds: ['chatgpt-plus', 'deepseek-api', 'mistral-api'] })
    const run = simulate(p, '', { quotaExhausted: true, reviewRequested: true }, 'coding')
    expect(run).toMatchObject({ author: { accessId: 'deepseek-api' }, reviewer: { accessId: 'mistral-api' } })
    expect(p.review.find((r) => r.authorFamily === 'deepseek')!.reviewers[0]!.id).not.toBe(run.reviewer!.id)
    expect(run.steps.find((s) => s.kind === 'review')!.askFirst).toBe(true)
    const review = JSON.parse(buildExportArtifacts(p).json.content).review.find((r: { authorFamily: string }) => r.authorFamily === 'deepseek')
    expect(review.reviewers.map((r: { askFirst: boolean }) => r.askFirst)).toEqual([false, true])
  })
})
