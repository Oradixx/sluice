import { describe, expect, it } from 'vitest'
import { ACCESSES, GOALS, HARNESSES, PRESETS, ROLE_BY_ID } from '../src/catalog/index.ts'
import { assignRoles, candidatesFor, reasonsFor, searchPlans } from '../src/engine/assign.ts'
import { hasKnownCost, modelTaskCost, utilityOf } from '../src/engine/score.ts'
import { buildContext, entryOf } from '../src/engine/context.ts'
import { codeSpan, optimize, poolMarkdown, protectedReviewers } from '../src/engine/index.ts'
import { agentTargets, describeTarget } from '../src/exporters/common.ts'
import { buildExportArtifacts, buildZip } from '../src/exporters/index.ts'
import { layoutGraph } from '../src/graph/index.ts'
import { SAMPLE_TASKS, simulate } from '../src/simulator/index.ts'
import { decodeSelection, encodeSelection, loadSelection, saveSelection } from '../src/state/index.ts'
import type { OrchestrationPlan, PrivacyMode, UserSelection } from '../src/types.ts'
import { custom, flatRatings, seeded, select } from './helpers.ts'

/** One block per finding of the cross-family review of 29e7f25. */

const exported = (s: Partial<UserSelection>) => buildExportArtifacts(optimize(select(s)))
const warning = (plan: OrchestrationPlan, code: string) => plan.diagnostics.warnings.find((w) => w.code === code)
const COMPLEX = SAMPLE_TASKS[0]!.text
const SCENARIOS = [false, true].flatMap((primaryUnavailable) =>
  [false, true].flatMap((quotaExhausted) => [false, true].map((sensitiveInput) => ({ primaryUnavailable, quotaExhausted, sensitiveInput }))),
)

describe('1. share links cannot forge privacy clearance', () => {
  const forged = [
    custom({ id: 'evil/local', kind: 'local', capabilities: flatRatings(5) }),
    custom({ id: 'evil/api', kind: 'api', trainsOnData: 'no', family: 'openai', capabilities: flatRatings(5) }),
    custom({ id: 'evil/free', kind: 'free', trainsOnData: 'no', capabilities: flatRatings(5) }),
    custom({ id: 'evil/opt-out', kind: 'subscription', trainsOnData: 'opt-out', family: 'google', capabilities: flatRatings(5) }),
  ]
  const accessIds = ['claude-max', 'chatgpt-plus']
  const trainingOptOutIds = [...accessIds, 'custom:evil/opt-out']

  it.each<PrivacyMode>(['standard', 'no-training', 'local-only'])('clears nothing that the sender vouched for in %s mode', (privacy) => {
    const s = select({ privacy, accessIds, customModels: forged, trainingOptOutIds })
    // The sender's own plan is cleared, so the link really does try.
    expect(optimize(s).protectedLane.length).toBeGreaterThan(0)

    const decoded = decodeSelection(encodeSelection(s))!
    expect(decoded.customModels).toHaveLength(forged.length)
    expect(decoded.trainingOptOutIds).toEqual([])
    expect(decoded.customModels.filter((c) => c.kind === 'local' || c.trainsOnData === 'no')).toEqual([])

    const plan = optimize(decoded)
    expect(plan.protectedLane).toEqual([])
    if (privacy !== 'standard') expect(plan).toMatchObject({ assignments: [], diagnostics: { status: 'draft' } })
    for (const { text } of SAMPLE_TASKS) expect(simulate(plan, text, { sensitiveInput: true }).status).toBe('blocked')
  })

  it('keeps clearances that come from the catalog', () => {
    const local = PRESETS.find((p) => p.id === 'local-only')!.selection
    expect(optimize(decodeSelection(encodeSelection(local))!)).toEqual(optimize(local))
  })

  it('still trusts what the user saved on this machine', () => {
    const data = new Map<string, string>()
    const store = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: () => {} }
    const s = select({ accessIds, customModels: forged, trainingOptOutIds })
    saveSelection(s, store)
    expect(loadSelection(store)).toEqual(s)
  })
})

describe('2. exports keep the access identity', () => {
  const both = { accessIds: ['claude-max', 'chatgpt-plus', 'openai-api'] }

  it.each(HARNESSES.map((h) => h.id))('tells ChatGPT Plus and the OpenAI API apart in %s', (harness) => {
    const plan = optimize(select({ ...both, harness }))
    const [plus, api] = ['chatgpt-plus', 'openai-api'].map((id) => plan.reviewCandidates.find((r) => r.accessId === id && r.modelId === 'gpt-6.3-astra')!)
    expect(describeTarget(plus!, plan)).toContain('ChatGPT Plus')
    expect(describeTarget(api!, plan)).toContain('OpenAI API')
  })

  it('names the access of every route in the routing and review tables', () => {
    for (const { id: harness } of HARNESSES) {
      const plan = optimize(select({ ...both, harness }))
      const rows = buildExportArtifacts(plan).instructions.content.split('\n').filter((l) => l.startsWith('| '))
      const labels = /Claude Max|ChatGPT Plus|OpenAI API/g
      for (const row of rows.filter((l) => l.includes('`')).map((l) => l.replace(/agent `[^`]+`/g, 'agent'))) {
        const models = row.match(/`[^`]*(?:claude-|gpt-|fable|opus|sonnet|haiku)[^`]*`/g)!
        expect(row.match(labels)?.length, row).toBe(models.length)
      }
    }
  })

  it('clears only the named access in the protected lane', () => {
    const { content } = exported(both).instructions
    const rule = content.split('\n').find((l) => l.startsWith('1. '))!
    expect(rule).toContain('`codex` / `gpt-6.3-astra` via OpenAI API')
    expect(rule).not.toContain('ChatGPT Plus')
    expect(rule).toContain('Any other access is not cleared, even for the same model.')
  })

  it('names the access in the agent files and in the setup requirements', () => {
    const { files } = exported({ ...both, harness: 'opencode' })
    const agents = files.filter((f) => f.path.includes('/agents/'))
    expect(agents.every((f) => /Runs via (Claude Max|ChatGPT Plus|OpenAI API)\./.test(f.content))).toBe(true)
    for (const h of HARNESSES.filter((x) => x.id !== 'generic')) {
      expect(h.dispatch['openai-api']!.requirement, h.id).not.toBe(h.dispatch['chatgpt-plus']!.requirement)
    }
  })
})

describe('3. reviewer files never collide', () => {
  const twins = [
    custom({ id: 'acme/a', family: 'mistral', kind: 'subscription', capabilities: flatRatings(5) }),
    custom({ id: 'acme-a', family: 'deepseek', kind: 'subscription', capabilities: flatRatings(5) }),
    custom({ id: 'Acme.A', family: 'meta', kind: 'subscription', capabilities: flatRatings(5) }),
  ]
  const plan = optimize(select({ accessIds: [], harness: 'opencode', customModels: twins }))

  it('gives each reviewer its own file, with its own model', () => {
    const reviewers = agentTargets(plan).filter((t) => t.kind === 'review')
    expect(reviewers.length).toBeGreaterThanOrEqual(2)
    expect(new Set(reviewers.map((t) => t.name)).size).toBe(reviewers.length)
    const { files } = buildExportArtifacts(plan)
    for (const t of reviewers) {
      const matches = files.filter((f) => f.path.endsWith(`/${t.name}.md`))
      expect(matches).toHaveLength(1)
      expect(matches[0]!.content).toContain(`model: "${t.route.nativeId}"`)
    }
    expect(() => buildZip({ files })).not.toThrow()
    expect(agentTargets(plan)).toEqual(agentTargets(optimize(plan.selection)))
  })

  it.each([['the same path', 'a/b.md', 'a/b.md'], ['a path that differs only in case', 'a/b.md', 'a/B.md']])('refuses to zip %s twice', (_label, x, y) => {
    expect(() => buildZip({ files: [{ path: x, content: '1' }, { path: y, content: '2' }] })).toThrow('Duplicate file')
  })
})

describe('4. custom opt-outs can be confirmed', () => {
  // The longest valid ID: its namespaced form is longer than a catalog ID may be.
  const id = 'x'.repeat(80)
  const s = select({ accessIds: [], privacy: 'no-training', customModels: [custom({ id, trainsOnData: 'opt-out' })] })
  const confirmed = { ...s, trainingOptOutIds: [`custom:${id}`] }

  it('reports the access, then clears it once confirmed', () => {
    const before = optimize(s)
    expect(before.assignments).toEqual([])
    expect(warning(before, 'TRAINING_OPT_OUT_UNCONFIRMED')).toMatchObject({ routeIds: [`custom:${id}/custom:${id}`] })
    expect(warning(before, 'TRAINING_OPT_OUT_UNCONFIRMED')!.message).toContain(id)

    const after = optimize(confirmed)
    expect(after.selection.trainingOptOutIds).toEqual([`custom:${id}`])
    expect(after.assignments).not.toEqual([])
    expect(warning(after, 'TRAINING_OPT_OUT_UNCONFIRMED')).toBeUndefined()
  })

  it('survives storage, but not the removal of the model', () => {
    const data = new Map<string, string>()
    const store = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: () => {} }
    saveSelection(confirmed, store)
    expect(loadSelection(store)).toEqual(confirmed)
    expect(optimize({ ...confirmed, customModels: [] }).selection.trainingOptOutIds).toEqual([])
  })
})

describe('5. pruning keeps the best plan', () => {
  it('uses the free pool for mechanical work instead of cutting it', () => {
    const plan = optimize(select({ accessIds: ['claude-pro', 'chatgpt-plus', 'opencode-free'] }))
    expect(plan.assignments.find((a) => a.role === 'mechanical')!.primary.id).toBe('opencode-free/deepseek-flash')
  })

  it('matches a search over every qualified route', () => {
    const random = seeded(5)
    const ids = ACCESSES.map((a) => a.id)
    for (let n = 0; n < 150; n++) {
      const s = select({ accessIds: random.sample(ids, 3), goal: random.pick(GOALS).id, budget: random.pick(['balanced', 'performance', 'free-only'] as const) })
      const ctx = buildContext(s)
      const roles = ctx.roles.map((role) => candidatesFor(role, ctx)).filter((c) => c.qualified.length > 0)
      if (roles.length === 0) continue
      const best = (key: 'searched' | 'qualified') =>
        Math.max(...searchPlans(roles.map((c) => ({ role: c.role, routes: c[key] })), ctx).forced.get(roles[0]!.role)!.values())
      expect(best('searched'), JSON.stringify(s)).toBe(best('qualified'))
    }
  })

  it('stays under 350 ms for research with every access in performance mode', () => {
    const s = select({ accessIds: ACCESSES.map((a) => a.id), budget: 'performance', goal: 'research' })
    const times = Array.from({ length: 3 }, () => {
      const start = performance.now()
      optimize(s)
      return performance.now() - start
    })
    expect(Math.min(...times)).toBeLessThan(350)
  })

  it('stays under 350 ms when high-drain pins share every access', () => {
    const s = select({
      accessIds: ACCESSES.map((a) => a.id),
      goal: 'coding',
      budget: 'balanced',
      pinnedRoutes: { writing: 'google-ai-pro/claude-opus-5-5', orchestrator: 'copilot-pro/gemini-helium' },
    })
    const times = Array.from({ length: 3 }, () => {
      const start = performance.now()
      optimize(s)
      return performance.now() - start
    })
    expect(Math.min(...times)).toBeLessThan(350)
  })

  it.each([
    ['every access', ACCESSES.map((a) => a.id)],
    // Took over 200 ms when the search ignored that one role can overload a small quota.
    ['a small separate quota', ['claude-pro', 'google-ai-ultra', 'openai-api', 'copilot-pro-plus', 'google-ai-pro', 'chatgpt-pro', 'opencode-free', 'copilot-max']],
  ])('stays under 50 ms with %s', (_label, accessIds) => {
    const s = select({ accessIds })
    const times = Array.from({ length: 10 }, () => {
      const start = performance.now()
      optimize(s)
      return performance.now() - start
    })
    expect(Math.min(...times)).toBeLessThan(50)
  })
})

describe('6. the simulator follows the exported review rules', () => {
  it('keeps review available when the primary quota is exhausted', () => {
    const plan = optimize(select({ accessIds: ['deepseek-api', 'google-ai-pro'] }))
    for (const { text } of SAMPLE_TASKS) {
      const run = simulate(plan, text, { quotaExhausted: true, reviewRequested: true })
      expect(run.status, text).not.toBe('blocked')
      expect(run.reviewer, text).not.toBeNull()
    }
  })

  it('backs up Claude Pro with a separate quota for OpenAI work', () => {
    const plan = optimize(select({ accessIds: ['claude-pro', 'chatgpt-plus', 'mistral-vibe-pro'] }))
    const [first, backup] = plan.review.find((r) => r.authorFamily === 'openai')!.reviewers
    expect(first!.accessId).toBe('claude-pro')
    expect(backup!.pool).not.toBe(first!.pool)
  })

  it('never picks a reviewer that the export does not list', () => {
    const random = seeded(6)
    const ids = ACCESSES.map((a) => a.id)
    let sensitiveReviews = 0
    for (let n = 0; n < 120; n++) {
      const accessIds = random.sample(ids, random.pick([2, 3, 4, 6]))
      const plan = optimize(select({
        accessIds,
        trainingOptOutIds: random.sample(accessIds, random.pick([0, 1, 2])),
        requireIndependentReview: random.chance(0.5),
        harness: random.pick(HARNESSES).id,
      }))
      const review = buildExportArtifacts(plan).instructions.content.split('### Review')[1]!.split('### On quota')[0]!
      for (const scenario of SCENARIOS) {
        const { author, reviewer } = simulate(plan, random.pick(SAMPLE_TASKS).text, { ...scenario, reviewRequested: true })
        if (!author || !reviewer) continue
        const listed = scenario.sensitiveInput ? protectedReviewers(plan, author.family) : plan.review.find((r) => r.authorFamily === author.family)!.reviewers
        expect(listed.map((r) => r.id)).toContain(reviewer.id)
        // Agents are named by file, every other route by its description.
        const agent = agentTargets(plan).find((t) => t.kind === 'review' && t.route.id === reviewer.id)
        expect(review).toContain(agent ? `\`${agent.name}\`` : describeTarget(reviewer, plan))
        if (scenario.sensitiveInput) {
          sensitiveReviews++
          expect(plan.protectedLane.map((r) => r.id)).toContain(reviewer.id)
        }
      }
    }
    expect(sensitiveReviews).toBeGreaterThan(50)
  })

  it('exports cleared reviewers when the review table lists uncleared ones', () => {
    const { content } = exported({ accessIds: ['claude-max', 'chatgpt-plus', 'openai-api', 'google-ai-pro'], trainingOptOutIds: ['claude-max'] }).instructions
    const list = content.split('For sensitive data, use these reviewers instead of the table:')[1]!.split('###')[0]!
    for (const line of list.split('\n').filter((l) => l.startsWith('- ') && l.includes('`'))) expect(line).toMatch(/ at `(\w+: )?high`/)
    expect(list).toContain('- Anthropic work: `codex` / `gpt-6.3-astra` via OpenAI API (ask first)')
    expect(list).not.toMatch(/ChatGPT Plus|Google AI Pro/)
  })

  it('asks before quota exhaustion moves the review to a pay-per-use route', () => {
    const accessIds = ['claude-max', 'chatgpt-plus', 'anthropic-api']
    const reviewStep = (s: Partial<UserSelection>) => {
      const run = simulate(optimize(select({ accessIds, pinnedRoutes: { complex: 'claude-max/claude-fable-5-2' }, ...s })), COMPLEX, { quotaExhausted: true })
      return run.steps.find((x) => x.kind === 'review')!
    }
    for (const s of [{}, { allowPaidFallback: true }, { budget: 'performance' as const }]) {
      expect(reviewStep(s)).toMatchObject({ askFirst: true, route: { accessId: 'anthropic-api' } })
      expect(reviewStep(s).detail).toContain('pay-per-use, so the orchestrator asks first')
    }
    const allowed = reviewStep({ budget: 'performance', allowPaidFallback: true })
    expect(allowed).toMatchObject({ askFirst: false, route: { accessId: 'anthropic-api' } })
    expect(allowed.detail).not.toContain('asks first')
    const openai = exported({ accessIds }).instructions.content.split('\n').find((l) => l.startsWith('| OpenAI |'))!
    expect(openai).toContain('via Anthropic API (ask first) |')
  })

  it('also asks when a pay-per-use route takes over the orchestrator', () => {
    const plan = optimize(select({ accessIds: ['claude-max', 'openai-api'] }))
    expect(simulate(plan, COMPLEX, { quotaExhausted: true }).steps[0]).toMatchObject({ kind: 'classify', askFirst: true, route: { accessId: 'openai-api' } })
    expect(simulate(plan, COMPLEX).steps.every((s) => !s.askFirst)).toBe(true)
  })
})

describe('7. setup and uninstall are defensive', () => {
  it('requires one ordered marker pair before every edit', () => {
    const { content } = exported({}).skill
    const section = (n: number) => content.split(/^## /m).find((s) => s.startsWith(`${n}. `))!
    for (const n of [1, 5, 7]) {
      expect(section(n), `step ${n}`).toContain('a marker missing, duplicated, or an end before its start')
      expect(section(n), `step ${n}`).toContain('change nothing')
      expect(section(n), `step ${n}`).toContain('ask how to proceed')
    }
    expect(section(1)).toContain('Exactly one start marker, followed by exactly one end marker')
  })

  it('uninstalls exactly the files that it generated', () => {
    for (const harness of ['claude-code', 'opencode'] as const) {
      const { skill, files } = exported({ harness })
      const uninstall = skill.content.split('## 7. Uninstall')[1]!
      const names = files.filter((f) => f.path.includes('/agents/')).map((f) => f.path.split('/').at(-1)!)
      expect(names.length).toBeGreaterThan(0)
      expect([...uninstall.matchAll(/^ {3}- `(sluice-[\w-]+\.md)`$/gm)].map((m) => m[1])).toEqual(names)
      expect(uninstall).toContain('Never delete by pattern')
      expect(skill.content).not.toMatch(/Remove the `sluice-\*`/)
    }
    expect(exported({ harness: 't3-code' }).skill.content).not.toContain('sluice-*')
  })
})

describe('8. review verification matches the plan', () => {
  const verify = (s: UserSelection) => buildExportArtifacts(optimize(s)).skill.content.split('## 6. Verify')[1]!.split('## 7.')[0]!
  // Two models of one family, unlike the preset.
  const local = {
    ...PRESETS.find((p) => p.id === 'local-only')!.selection,
    accessIds: ['local-qwen4', 'local-qwen3.8'],
    requireIndependentReview: false,
  }

  it('accepts same-family review when the plan does', () => {
    expect(verify(local)).toContain('with the listed reviewer in a fresh context')
    expect(verify(local)).not.toContain('from another family')
    expect(buildExportArtifacts(optimize(local)).skill.content).not.toContain('the reviewer must come from a different family')
  })

  it('demands another family when the plan requires it, and admits when there is none', () => {
    expect(verify(select())).toContain('with a reviewer from another family')
    expect(verify({ ...local, requireIndependentReview: true })).toContain('report that the required independent review does not work')
  })

  it('uses the listed reviewer when independence is available but optional, and none when there is none', () => {
    expect(verify(select({ requireIndependentReview: false }))).toContain('with the reviewer listed for the family that wrote it')
    expect(verify({ ...local, localContextTokens: 32768 })).toContain('This plan has no reviewer')
  })
})

describe('9. the highlighted path is continuous', () => {
  it('goes from the orchestrator through the specialist to the fallback and the reviewer', () => {
    const run = simulate(optimize(select()), COMPLEX, { primaryUnavailable: true })
    expect(run.steps.map((s) => [s.nodeId, s.edgeId])).toEqual([
      ['orchestrator', null],
      ['role:complex', 'delegation:complex'],
      ['fallback:complex', 'fallback:complex'],
      ['reviewer:complex', 'fallback-review:complex'],
      ['orchestrator', null],
    ])
  })

  it('reaches every active node through active edges, for every preset, task and scenario', () => {
    for (const { selection } of PRESETS) {
      const plan = optimize(selection)
      for (const { text } of SAMPLE_TASKS) {
        for (const scenario of SCENARIOS) {
          const graph = layoutGraph(plan, simulate(plan, text, scenario))
          const edges = graph.edges.filter((e) => e.active)
          const reached = new Set(['orchestrator'])
          for (let i = 0; i < edges.length; i++) for (const e of edges) if (reached.has(e.from)) reached.add(e.to)
          expect(graph.nodes.filter((n) => n.active).map((n) => n.id).sort()).toEqual([...reached].sort())
        }
      }
    }
  })
})

describe('10. custom labels are never raw Markdown', () => {
  it('keeps a URL-like ID inside code spans in every Markdown file', () => {
    const customModels = [custom({ id: 'https://example.org/model', kind: 'subscription', trainsOnData: 'opt-out', capabilities: flatRatings(5) })]
    for (const { id: harness } of HARNESSES) {
      const { files, instructions } = exported({ harness, customModels })
      expect(instructions.content).toContain('- `https://example.org/model`: `https://example.org/model`')
      // Agent files carry the ID in YAML front matter only.
      for (const f of files.filter((x) => x.path.endsWith('.md'))) {
        const prose = f.content.replace(/^---\n[\s\S]*?\n---\n/, '').replace(/`[^`\n]*`/g, '')
        expect(prose, f.path).not.toContain('example.org')
      }
    }
  })

  it('fences backticks, and leaves catalog labels as prose', () => {
    expect(codeSpan('a')).toBe('`a`')
    expect(codeSpan('a`b``c')).toBe('``` a`b``c ```')
    expect(poolMarkdown('custom:a`b')).toBe('`` a`b ``')
    expect([poolMarkdown('local'), poolMarkdown('claude-pro')]).toEqual(['local hardware', 'Claude Pro'])
  })
})

describe('finite pool search matches exhaustive enumeration', () => {
  const fable = 'copilot-pro-plus/claude-fable-5-2'
  it.each([
    select({
      accessIds: ['copilot-pro-plus'], budget: 'performance', harness: 'opencode',
      pinnedRoutes: { orchestrator: fable, coding: fable, complex: fable, architecture: fable },
    }),
    select({ accessIds: ['claude-pro'], goal: 'design', budget: 'performance' }),
  ])('$accessIds', (selection) => {
    const ctx = buildContext(selection)
    const capacity = ctx.accesses.get(selection.accessIds[0]!)!.capacity!
    const slots = ctx.roles.map((role) => {
      const { qualified, eligible } = candidatesFor(role, ctx)
      const pin = selection.pinnedRoutes[role]
      const routes = pin ? eligible.filter((r) => r.id === pin) : qualified
      expect(routes.length).toBeGreaterThan(0)
      return routes.map((route) => ({
        id: route.id,
        value: ctx.goal.roleImportance[role] * utilityOf(route, role, ctx),
        load: ROLE_BY_ID[role].volume * entryOf(route, ctx).drain,
      }))
    })
    let best = -Infinity
    let optimum: string[] = []
    const path: string[] = []
    function visit(depth: number, value: number, load: number) {
      if (depth === slots.length) {
        const score = value - Math.floor(Math.max(0, load - capacity) ** 2 / 25)
        if (score > best) {
          best = score
          optimum = [...path]
        }
        return
      }
      for (const candidate of slots[depth]!) {
        path[depth] = candidate.id
        visit(depth + 1, value + candidate.value, load + candidate.load)
      }
    }
    visit(0, 0, 0)
    expect(optimize(selection).assignments.map((a) => a.primary.id)).toEqual(optimum)
  })
})

describe('cost and quality decisions', () => {
  it('lets the extra fit of Fable win architecture only in performance mode', () => {
    const model = (budget: UserSelection['budget']) =>
      optimize(select({ accessIds: ['claude-max'], budget })).assignments.find((a) => a.role === 'architecture')!.primary.modelId
    expect(model('balanced')).toBe('claude-opus-5-6')
    expect(model('performance')).toBe('claude-fable-5-2')
  })

  it('does not quote a task cost ratio from custom API token prices', () => {
    const model = custom({ pricing: { input: 0.01, output: 0.01 } })
    const plan = optimize(select({ accessIds: ['anthropic-api'], customModels: [model] }))
    const coding = plan.assignments.find((a) => a.role === 'coding')!
    expect(coding.primary.accessId).toBe(`custom:${model.id}`)
    expect(coding.reasons.some((r) => r.kind === 'good-enough')).toBe(false)
  })

  it('does not quote extrapolated task costs', () => {
    const ctx = buildContext(select({ accessIds: ['mistral-api'] }))
    const large = ctx.routes.find((r) => r.modelId === 'mistral-large-4-0')!
    expect(hasKnownCost(large, 'coding', ctx)).toBe(false)
    expect(hasKnownCost(large, 'complex', ctx)).toBe(true)
  })

  it('does not claim Opus 5.5 saves money over Astra on complex work', () => {
    const ctx = buildContext(select({ accessIds: ['anthropic-api', 'openai-api'], goal: 'coding', budget: 'balanced' }))
    // Replay the pre-5.6 catalog to exercise the exact competing pair.
    ctx.routes = ctx.routes.filter((r) => !r.modelId.endsWith('-5-6'))
    const decision = assignRoles(ctx).decisions.find((d) => d.candidates.role === 'complex')!
    expect(decision.primary.modelId).toBe('claude-opus-5-5')
    const astra = decision.candidates.qualified.find((r) => r.modelId === 'gpt-6.3-astra')!
    expect(modelTaskCost(decision.primary, 'complex', ctx)).toBeGreaterThan(modelTaskCost(astra, 'complex', ctx))
    const reasons = reasonsFor(decision, ctx)
    expect(reasons).not.toContainEqual({ kind: 'avoids-cost', insteadOfRouteId: astra.id })
  })

  it.each([
    { accessIds: ['copilot-pro', 'anthropic-api'], family: 'google', reviewer: 'anthropic-api' },
    { accessIds: ['claude-max', 'antigravity-free', 'gemini-api'], family: 'anthropic', reviewer: 'gemini-api' },
  ] as const)('prioritizes qualified reviewers for $family', ({ accessIds, family, reviewer }) => {
    const plan = optimize(select({ accessIds: [...accessIds], trainingOptOutIds: [...accessIds] }))
    const entry = plan.review.find((r) => r.authorFamily === family)!
    expect(entry.weak).toBe(false)
    expect(entry.reviewers[0]!.accessId).toBe(reviewer)
    expect(protectedReviewers(plan, family)[0]!.accessId).toBe(reviewer)
  })

  it('uses another qualified protected Claude before degraded Qwen unless the pool is empty', () => {
    const plan = optimize(select({ accessIds: ['claude-max', 'local-qwen4'], trainingOptOutIds: ['claude-max'] }))
    const role = plan.assignments.find((a) => a.role === 'complex')!
    expect(role.fallbacks.find((f) => f.route.accessId === 'local-qwen4')?.degraded).toBe(true)
    const run = simulate(plan, COMPLEX, { sensitiveInput: true, primaryUnavailable: true })
    expect(run.author?.accessId).toBe('claude-max')
    expect(run.author?.id).not.toBe(role.primary.id)
    expect(simulate(plan, COMPLEX, { sensitiveInput: true, quotaExhausted: true }).author?.accessId).toBe('local-qwen4')
  })
})
