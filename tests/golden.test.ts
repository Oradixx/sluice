import { describe, expect, it } from 'vitest'
import { ACCESS_BY_ID, DEFAULT_SELECTION, GOALS, PRESETS, ROLE_BY_ID } from '../src/catalog/index.ts'
import { explainReason, optimize } from '../src/engine/index.ts'
import { buildExportArtifacts } from '../src/exporters/index.ts'
import { SAMPLE_TASKS, classifyTask, simulate } from '../src/simulator/index.ts'
import type { HarnessId, OrchestrationPlan, UserSelection } from '../src/types.ts'
import { EXAMPLES, custom, flatRatings, select } from './helpers.ts'

const preset = (id: string) => EXAMPLES.find((p) => p.id === id)!.selection

/** Compact view: "route @ effort" per role, then the reviewer per author family. */
function summary(plan: OrchestrationPlan) {
  return {
    status: plan.diagnostics.status,
    roles: Object.fromEntries(plan.assignments.map((a) => [a.role, `${a.primary.id} @ ${a.effort}`])),
    review: Object.fromEntries(plan.review.map((r) => [r.authorFamily, r.reviewers[0]?.id ?? null])),
  }
}

describe('presets', () => {
  it('are the three contracted presets, all ready to use', () => {
    expect(PRESETS.map((p) => p.id)).toEqual(['balanced-team', 'free-first', 'local-only'])
    for (const p of EXAMPLES) {
      expect(optimize(p.selection).diagnostics).toMatchObject({ status: 'ready', rolesCovered: { count: 8, total: 8 } })
    }
  })

  it('balanced-team', () => expect(summary(optimize(preset('balanced-team')))).toMatchInlineSnapshot(`
    {
      "review": {
        "anthropic": "chatgpt-plus/gpt-6.3-astra",
        "google": "chatgpt-plus/gpt-6.3-astra",
        "openai": "claude-pro/claude-opus-5-6",
      },
      "roles": {
        "architecture": "chatgpt-plus/gpt-6.3-astra @ high",
        "coding": "chatgpt-plus/gpt-6.2-sol @ medium",
        "complex": "claude-pro/claude-opus-5-6 @ high",
        "design": "chatgpt-plus/gpt-6.3-astra @ high",
        "mechanical": "google-ai-pro/gemini-helium @ low",
        "orchestrator": "claude-pro/claude-opus-5-6 @ medium",
        "research": "google-ai-pro/gemini-helium @ medium",
        "writing": "claude-pro/claude-sonnet-5-6 @ medium",
      },
      "status": "ready",
    }
  `))
  it('developer-workstation', () => expect(summary(optimize(preset('developer-workstation')))).toMatchInlineSnapshot(`
    {
      "review": {
        "anthropic": "chatgpt-plus/gpt-6.3-astra",
        "google": "chatgpt-plus/gpt-6.3-astra",
        "openai": "claude-max/claude-opus-5-6",
      },
      "roles": {
        "architecture": "chatgpt-plus/gpt-6.3-astra @ high",
        "coding": "claude-max/claude-opus-5-6 @ high",
        "complex": "claude-max/claude-opus-5-6 @ high",
        "design": "chatgpt-plus/gpt-6.3-astra @ high",
        "mechanical": "copilot-pro/gemini-helium @ low",
        "orchestrator": "claude-max/claude-opus-5-6 @ medium",
        "research": "copilot-pro/gemini-helium @ medium",
        "writing": "claude-max/claude-sonnet-5-6 @ medium",
      },
      "status": "ready",
    }
  `))
  it('design-studio', () => expect(summary(optimize(preset('design-studio')))).toMatchInlineSnapshot(`
    {
      "review": {
        "anthropic": "chatgpt-plus/gpt-6.3-astra",
        "google": "chatgpt-plus/gpt-6.3-astra",
        "openai": "claude-max/claude-opus-5-6",
      },
      "roles": {
        "architecture": "chatgpt-plus/gpt-6.3-astra @ high",
        "coding": "chatgpt-plus/gpt-6.2-sol @ medium",
        "complex": "claude-max/claude-opus-5-6 @ high",
        "design": "chatgpt-plus/gpt-6.3-astra @ high",
        "mechanical": "google-ai-pro/gemini-helium @ low",
        "orchestrator": "claude-max/claude-opus-5-6 @ medium",
        "research": "google-ai-pro/gemini-helium @ medium",
        "writing": "claude-max/claude-sonnet-5-6 @ medium",
      },
      "status": "ready",
    }
  `))
  it('research-desk', () => expect(summary(optimize(preset('research-desk')))).toMatchInlineSnapshot(`
    {
      "review": {
        "anthropic": "google-ai-ultra/gemini-4-neon",
        "google": "claude-pro/claude-opus-5-6",
        "openai": "claude-pro/claude-opus-5-6",
      },
      "roles": {
        "architecture": "claude-pro/claude-opus-5-6 @ high",
        "coding": "google-ai-ultra/gemini-helium @ medium",
        "complex": "claude-pro/claude-opus-5-6 @ high",
        "design": "claude-pro/claude-opus-5-6 @ high",
        "mechanical": "google-ai-ultra/gemini-helium @ low",
        "orchestrator": "claude-pro/claude-opus-5-6 @ medium",
        "research": "google-ai-ultra/gemini-4-neon @ high",
        "writing": "claude-pro/claude-sonnet-5-6 @ medium",
      },
      "status": "ready",
    }
  `))
  it('local-only', () => expect(summary(optimize(preset('local-only')))).toMatchInlineSnapshot(`
    {
      "review": {
        "meta": "local-qwen4/qwen4:35b-a3b",
        "qwen": "local-muse-glimmer/muse-glimmer-1.5:30b",
      },
      "roles": {
        "architecture": "local-muse-glimmer/muse-glimmer-1.5:30b @ high",
        "coding": "local-muse-glimmer/muse-glimmer-1.5:30b @ medium",
        "complex": "local-muse-glimmer/muse-glimmer-1.5:30b @ high",
        "design": "local-muse-glimmer/muse-glimmer-1.5:30b @ high",
        "mechanical": "local-muse-glimmer/muse-glimmer-1.5:30b @ low",
        "orchestrator": "local-muse-glimmer/muse-glimmer-1.5:30b @ medium",
        "research": "local-muse-glimmer/muse-glimmer-1.5:30b @ medium",
        "writing": "local-muse-glimmer/muse-glimmer-1.5:30b @ medium",
      },
      "status": "ready",
    }
  `))
  it('free-first', () => expect(summary(optimize(preset('free-first')))).toMatchInlineSnapshot(`
    {
      "review": {
        "deepseek": "antigravity-free/gemini-helium",
        "google": "opencode-free/deepseek-flash",
        "meta": "antigravity-free/gemini-helium",
      },
      "roles": {
        "architecture": "antigravity-free/gemini-helium @ high",
        "coding": "antigravity-free/gemini-helium @ low",
        "complex": "antigravity-free/gemini-helium @ high",
        "design": "antigravity-free/gemini-helium @ medium",
        "mechanical": "opencode-free/deepseek-flash @ low",
        "orchestrator": "antigravity-free/gemini-helium @ low",
        "research": "antigravity-free/gemini-helium @ low",
        "writing": "antigravity-free/gemini-helium @ low",
      },
      "status": "ready",
    }
  `))

  it('never use pay-per-use for a free-only budget', () => {
    const plan = optimize({ ...preset('free-first'), accessIds: ['antigravity-free', 'opencode-free', 'openai-api', 'anthropic-api'] })
    expect(JSON.stringify(plan.assignments.map((a) => [a.primary, a.fallbacks]))).not.toMatch(/-api"/)
  })
})

describe('Free only keeps the strength of a plan that the user pays for', () => {
  const FREE = ['antigravity-free', 'opencode-free', 'local-muse-glimmer']
  const team = (s: Partial<UserSelection>) => optimize(select({ budget: 'free-only', ...s }))
  const efforts = (s: Partial<UserSelection>) => Object.fromEntries(team(s).assignments.map((a) => [a.role, a.effort]))
  /** "route @ effort, then the backups" per role, and the reviewers of each family. */
  const everything = (p: OrchestrationPlan) => ({
    ...Object.fromEntries(p.assignments.map((a) => [a.role, [`${a.primary.id} @ ${a.effort}`, ...a.fallbacks.map((f) => `${f.route.id} @ ${f.effort}`)].join(', ')])),
    review: p.review.map((r) => `${r.authorFamily}: ${r.reviewers.map((x) => x.id).join(', ')}`),
  })

  it('gives three subscriptions their full models and efforts', () => {
    // What this team gave before Free only picked lighter models.
    expect(everything(team({ accessIds: ['claude-max', 'chatgpt-plus', 'google-ai-ultra'] }))).toEqual({
      orchestrator: 'chatgpt-plus/gpt-6.3-astra @ medium, claude-max/claude-opus-5-6 @ medium, google-ai-ultra/gemini-4-neon @ medium',
      research: 'google-ai-ultra/gemini-helium @ medium, chatgpt-plus/gpt-6.2-sol @ medium, claude-max/claude-sonnet-5-6 @ medium',
      coding: 'chatgpt-plus/gpt-6.2-sol @ medium, google-ai-ultra/gemini-helium @ medium, claude-max/claude-sonnet-5-6 @ medium',
      complex: 'claude-max/claude-opus-5-6 @ high, chatgpt-plus/gpt-6.3-astra @ high, google-ai-ultra/gemini-4-neon @ high',
      design: 'chatgpt-plus/gpt-6.3-astra @ high, claude-max/claude-opus-5-6 @ high, google-ai-ultra/claude-opus-5-5 @ high',
      architecture: 'chatgpt-plus/gpt-6.3-astra @ high, claude-max/claude-opus-5-6 @ high, google-ai-ultra/gemini-4-neon @ high',
      writing: 'google-ai-ultra/gemini-helium @ medium, claude-max/claude-sonnet-5-6 @ medium, chatgpt-plus/gpt-6.3-astra @ medium',
      mechanical: 'google-ai-ultra/gemini-helium @ low, claude-max/claude-haiku-5-5 @ low, chatgpt-plus/gpt-6.2-sol @ low',
      review: [
        'anthropic: chatgpt-plus/gpt-6.3-astra, google-ai-ultra/gemini-4-neon',
        'google: chatgpt-plus/gpt-6.3-astra, claude-max/claude-opus-5-6',
        'openai: claude-max/claude-opus-5-6, google-ai-ultra/gemini-4-neon',
      ],
    })
  })

  it('gives the Free first preset the plan of the former Budget goal', () => {
    expect(everything(optimize(preset('free-first')))).toEqual({
      orchestrator: 'antigravity-free/gemini-helium @ low, antigravity-free/gemini-4-hydrogen @ low',
      research: 'antigravity-free/gemini-helium @ low, opencode-free/deepseek-flash @ low, local-muse-glimmer/muse-glimmer-1.5:30b @ low',
      coding: 'antigravity-free/gemini-helium @ low, opencode-free/deepseek-flash @ low, local-muse-glimmer/muse-glimmer-1.5:30b @ low',
      complex: 'antigravity-free/gemini-helium @ high, antigravity-free/gemini-4-hydrogen @ high, opencode-free/deepseek-flash @ high, local-muse-glimmer/muse-glimmer-1.5:30b @ high',
      design: 'antigravity-free/gemini-helium @ medium, opencode-free/deepseek-flash @ high, local-muse-glimmer/muse-glimmer-1.5:30b @ medium',
      architecture: 'antigravity-free/gemini-helium @ high, antigravity-free/gemini-4-hydrogen @ high, opencode-free/deepseek-flash @ high, local-muse-glimmer/muse-glimmer-1.5:30b @ high',
      writing: 'antigravity-free/gemini-helium @ low, opencode-free/deepseek-flash @ low, local-muse-glimmer/muse-glimmer-1.5:30b @ low',
      mechanical: 'opencode-free/deepseek-flash @ low, antigravity-free/gemini-helium @ low, local-muse-glimmer/muse-glimmer-1.5:30b @ low',
      review: [
        'deepseek: antigravity-free/gemini-helium, local-muse-glimmer/muse-glimmer-1.5:30b',
        'google: opencode-free/deepseek-flash, local-muse-glimmer/muse-glimmer-1.5:30b',
        'meta: antigravity-free/gemini-helium, opencode-free/deepseek-flash',
      ],
    })
  })

  it('lowers the effort of a team without a subscription, until the user adds one', () => {
    const lighter = { orchestrator: 'low', research: 'low', coding: 'low', writing: 'low' }
    const full = { orchestrator: 'medium', research: 'medium', coding: 'medium', writing: 'medium' }
    expect(efforts({ accessIds: FREE })).toMatchObject(lighter)
    expect(efforts({ accessIds: FREE, budget: 'balanced' })).toMatchObject(full)
    expect(efforts({ accessIds: [...FREE, 'claude-pro'] })).toMatchObject(full)
    // An API stays unused here, so it changes nothing. A custom model counts for what it is.
    expect(efforts({ accessIds: [...FREE, 'openai-api'] })).toMatchObject(lighter)
    for (const kind of ['free', 'local', 'api'] as const) expect(efforts({ accessIds: FREE, customModels: [custom({ kind })] }), kind).toMatchObject(lighter)
    expect(efforts({ accessIds: FREE, customModels: [custom({ kind: 'subscription' })] })).toMatchObject(full)
  })
})

describe('light work goes to a cheaper model that is good enough', () => {
  const plan = (accessIds: string[], s: Partial<UserSelection> = {}) => optimize(select({ harness: 'generic', accessIds, ...s }))
  const models = (p: OrchestrationPlan) => Object.fromEntries(p.assignments.map((a) => [a.role, a.primary.modelId]))
  const LIGHT = ['research', 'coding', 'writing', 'mechanical']

  it('keeps the flagship for demanding roles and delegates the rest', () => {
    expect(models(plan(['claude-max']))).toEqual({
      orchestrator: 'claude-opus-5-6',
      complex: 'claude-opus-5-6',
      design: 'claude-opus-5-6',
      architecture: 'claude-opus-5-6',
      research: 'claude-sonnet-5-6',
      coding: 'claude-sonnet-5-6',
      writing: 'claude-sonnet-5-6',
      mechanical: 'claude-haiku-5-5',
    })
    expect(plan(['claude-max']).reviewCandidates[0]!.modelId).toBe('claude-opus-5-6')
  })

  it('takes the strongest model everywhere when the user asks for performance', () => {
    const p = models(plan(['claude-max'], { budget: 'performance' }))
    for (const role of LIGHT) expect(['claude-fable-5-2', 'claude-opus-5-6'], role).toContain(p[role])
    // The extra cost of a paid API is for the other budgets.
    const paid = plan(['claude-pro', 'openai-api'], { budget: 'performance' })
    expect(paid.assignments.find((a) => a.role === 'design')!.primary.id).toBe('openai-api/gpt-6.3-astra')
  })

  it('does not cut the role that the goal puts first', () => {
    expect(models(plan(['claude-max'], { goal: 'writing' })).writing).toBe('claude-opus-5-6')
    expect(models(plan(['chatgpt-pro'], { goal: 'coding' })).coding).toBe('gpt-6.3-astra')
    expect(models(plan(['google-ai-ultra'], { goal: 'research' })).research).toBe('gemini-4-neon')
  })

  it('never accepts a weak model just because it is cheap', () => {
    for (const id of ['chatgpt-plus', 'chatgpt-pro', 'openai-api']) {
      expect(Object.values(models(plan([id]))), id).not.toContain('gpt-6-luna')
    }
  })

  it('does not pay for light work while the subscription has quota left', () => {
    for (const ids of [['claude-pro', 'openai-api'], ['chatgpt-pro', 'anthropic-api'], ['google-ai-ultra', 'openai-api', 'anthropic-api']]) {
      for (const a of plan(ids).assignments.filter((x) => LIGHT.includes(x.role))) expect(a.primary.accessId, a.role).toBe(ids[0])
    }
  })

  it('explains the choice', () => {
    const p = plan(['claude-max'])
    const reasons = (role: string) => p.assignments.find((a) => a.role === role)!.reasons.map((r) => explainReason(r, p))
    expect(reasons('coding')).toContain('Good enough for this role. A task with Claude Opus 5.6 costs about 2.2× as much at API prices.')
    expect(reasons('complex').join(' ')).not.toContain('Good enough')
  })

  it("keeps the goal's priority roles included and spills lower-priority demanding work to the API under quota pressure", () => {
    const on = (accessIds: string[], goal: UserSelection['goal'], role: string) =>
      plan(accessIds, { goal }).assignments.find((a) => a.role === role)!.primary.accessId
    expect(on(['antigravity-free', 'deepseek-api'], 'coding', 'orchestrator')).toBe('antigravity-free')
    expect(on(['claude-pro', 'openai-api'], 'coding', 'orchestrator')).toBe('claude-pro')
    const coding = ['claude-pro', 'anthropic-api', 'openai-api']
    expect(on(coding, 'coding', 'coding')).toBe('claude-pro')
    expect(on(coding, 'coding', 'complex')).toBe('claude-pro')
    expect(on(coding, 'coding', 'orchestrator')).toBe('anthropic-api')
    const writing = ['claude-pro', 'anthropic-api']
    expect(on(writing, 'writing', 'writing')).toBe('claude-pro')
    expect(on(writing, 'writing', 'orchestrator')).toBe('claude-pro')
    expect(on(writing, 'writing', 'complex')).toBe('anthropic-api')
  })

  it('still pays for a flagship when the included models are much weaker', () => {
    const p = plan(['antigravity-free', 'anthropic-api'])
    expect(p.assignments.find((a) => a.role === 'complex')!.primary.id).toBe('anthropic-api/claude-opus-5-6')
  })

  it('gives only reasons that decided the choice', () => {
    const reasonsOf = (p: OrchestrationPlan, role: string) => p.assignments.find((a) => a.role === role)!.reasons
    // A tie on utility, settled by the quota alone.
    expect(reasonsOf(plan(['copilot-pro']), 'mechanical').map((r) => r.kind)).toContain('spares-quota')
    // The small Claude quota on Google plans is a guess, so it never inflates the ratio.
    const google = plan(['google-ai-pro'], { goal: 'coding', harness: 'antigravity' })
    for (const a of google.assignments) {
      for (const r of a.reasons) if (r.kind === 'good-enough') expect(r.timesCheaper, a.role).toBeLessThan(10)
    }
    for (const accessIds of [['chatgpt-plus', 'anthropic-api'], ['claude-pro', 'gemini-api'], ['antigravity-free', 'mistral-vibe-pro']]) {
      for (const { id: goal } of GOALS) {
        const p = plan(accessIds, { goal })
        for (const a of p.assignments) {
          const reason = a.reasons.find((r) => r.kind === 'good-enough')
          if (!reason) continue
          // Never praises a paid model over an included one, or one the optimizer found no cheaper, for its low cost.
          if (a.primary.accessId.endsWith('-api')) expect(ACCESS_BY_ID.get(reason.insteadOfRouteId.split('/')[0]!)?.kind, `${goal} ${a.role}`).toBe('api')
          expect(a.primary.modelId, `${goal} ${a.role}`).not.toBe('mistral-5-flash')
        }
      }
    }
    // A weaker model that wins only because the other one is paid is not "good enough".
    const weak = reasonsOf(plan(['mistral-vibe-pro', 'deepseek-api']), 'coding').map((r) => r.kind)
    expect(weak).toContain('avoids-cost')
    expect(weak).not.toContain('good-enough')
  })

  it('handles models with no price, a zero price or local weights', () => {
    const customModels = [
      custom({ id: 'acme/unpriced', kind: 'subscription' }),
      custom({ id: 'acme/zero', pricing: { input: 0, output: 0 } }),
      custom({ id: 'acme/local', kind: 'local' }),
    ]
    for (const m of customModels) {
      const p = plan(['claude-max'], { customModels: [m] })
      const texts = p.assignments.flatMap((a) => a.reasons.map((r) => explainReason(r, p)))
      expect(p.assignments, m.id).toHaveLength(8)
      expect(texts.join(' '), m.id).not.toMatch(/NaN|Infinity|1\/0/)
    }
    // An assumed cost is never quoted, whether the custom model wins or loses.
    const strong = { ...flatRatings(5), speed: 3 } as const
    for (const m of [custom({ kind: 'subscription' }), custom({ kind: 'free' }), custom(), custom({ kind: 'subscription', capabilities: strong }), custom({ capabilities: strong })]) {
      for (const accessIds of [['claude-pro'], ['anthropic-api']]) {
        const p = plan(accessIds, { customModels: [m] })
        for (const a of p.assignments) {
          for (const r of a.reasons) {
            if (r.kind === 'good-enough') expect(`${a.primary.id} ${r.insteadOfRouteId}`, `${m.kind} ${a.role}`).not.toContain('acme')
          }
        }
      }
    }
    const local = plan(['claude-max'], { customModels: [customModels[2]!] }).assignments.find((a) => a.role === 'coding')!
    expect(local.primary.modelId).toBe('custom:acme/local')
    expect(local.reasons).toContainEqual({ kind: 'no-marginal-cost', access: 'local' })
  })
})

describe('separate Claude and Gemini quotas on paid Google plans', () => {
  const CLAUDE = 'google-ai-pro:claude'
  const plan = (s: Partial<UserSelection> = {}) => optimize(select({ harness: 'antigravity', accessIds: ['google-ai-pro'], ...s }))

  it('backs up every role with the other quota, for free', () => {
    for (const id of ['google-ai-pro', 'google-ai-ultra']) {
      const p = plan({ accessIds: [id] })
      expect(p.diagnostics.fallbackCoverage, id).toMatchObject({ count: 8, total: 8 })
      for (const { primary, fallbacks } of p.assignments) {
        expect(fallbacks.map((f) => [f.route.accessId, f.askFirst])).toEqual([[id, false]])
        expect(fallbacks[0]!.route.family).not.toBe(primary.family)
      }
    }
  })

  it.each([
    [['openai-api']],
    // The same Gemini models fit better than Claude, but they cost money.
    [['gemini-api']],
    // Two APIs could fill both fallback slots.
    [['gemini-api', 'deepseek-api']],
    [['anthropic-api', 'openai-api', 'gemini-api', 'deepseek-api', 'mistral-api']],
  ])('tries the other quota before a pay-per-use route, with %s', (apis) => {
    for (const { id: goal } of GOALS) {
      const p = plan({ goal, accessIds: ['google-ai-pro', ...apis] })
      const onPlan = p.assignments.filter((a) => a.primary.accessId === 'google-ai-pro')
      expect(onPlan.length).toBeGreaterThan(0)
      for (const { role, primary, alternatives, fallbacks } of onPlan) {
        const qualifies = alternatives.some((a) => a.route.accessId === 'google-ai-pro' && a.route.pool !== primary.pool)
        if (qualifies) expect(fallbacks[0]!.route.accessId, `${goal}: ${role} on ${primary.id}`).toBe('google-ai-pro')
      }
    }
  })

  it('keeps a better free tier in the list when the other quota moves up', () => {
    const p = plan({ harness: 'generic', accessIds: ['google-ai-pro', 'opencode-free', 'gemini-api'], pinnedRoutes: { mechanical: 'google-ai-pro/gemini-helium' } })
    const mechanical = p.assignments.find((a) => a.role === 'mechanical')!
    expect(mechanical.fallbacks.map((f) => f.route.pool)).toEqual(['opencode-free', CLAUDE])
  })

  it('applies to reviewers', () => {
    const p = plan({ harness: 'generic', goal: 'research', budget: 'performance', accessIds: ['google-ai-pro', 'chatgpt-plus', 'gemini-api'] })
    expect(p.review.find((r) => r.authorFamily === 'openai')!.reviewers.map((r) => r.pool)).toEqual(['google-ai-pro', CLAUDE])
  })

  it('applies to sensitive work in the simulator', () => {
    const p = plan({
      harness: 'generic', budget: 'performance',
      accessIds: ['google-ai-pro', 'chatgpt-plus', 'copilot-pro', 'anthropic-api'], trainingOptOutIds: ['google-ai-pro'],
      pinnedRoutes: { research: 'google-ai-pro/gemini-4-neon' },
    })
    const task = SAMPLE_TASKS.find((t) => t.id === 'summarize-document')!.text
    expect(simulate(p, task, { sensitiveInput: true, quotaExhausted: true }).author!.id).toBe('google-ai-pro/claude-sonnet-5-5')
  })

  it('keeps a better subscription ahead of the other Google quota', () => {
    const pinnedRoutes = { research: 'google-ai-pro/gemini-4-neon' }
    const research = plan({ accessIds: ['google-ai-pro', 'chatgpt-plus', 'openai-api'], pinnedRoutes }).assignments.find((a) => a.role === 'research')!
    expect(research.primary.pool).toBe('google-ai-pro')
    expect(research.fallbacks.map((f) => f.route.pool)).toEqual(['chatgpt-plus', CLAUDE])
  })

  it('never plans more Claude work than its small quota holds, whatever the goal', () => {
    for (const { id: goal } of GOALS) {
      for (const accessIds of [['google-ai-pro'], ['google-ai-ultra'], ['google-ai-pro', 'chatgpt-plus'], ['google-ai-pro', 'claude-pro']]) {
        const p = plan({ goal, accessIds, harness: 'generic' })
        // Written work only: Claude is often the one reviewer of Gemini there, which the plan reports.
        const used = p.assignments.filter((a) => a.primary.pool.endsWith(':claude')).reduce((sum, { role, primary }) => {
          const access = ACCESS_BY_ID.get(primary.accessId)!
          return sum + (ROLE_BY_ID[role].volume * access.models.find((m) => m.modelId === primary.modelId)!.drain) / access.capacity!
        }, 0)
        expect(used, `${goal} with ${accessIds.join(' + ')}`).toBeLessThanOrEqual(1)
      }
    }
  })

  it.each([
    ['Gemini', 'google-ai-pro', 'google-ai-pro/gemini-4-neon', 'anthropic'],
    ['Claude', CLAUDE, 'google-ai-pro/claude-opus-5-5', 'google'],
  ])('when the %s quota runs out, the other family writes, reviews its own work and a person checks it', (_label, empty, pin, writer) => {
    const run = simulate(plan({ pinnedRoutes: { complex: pin } }), SAMPLE_TASKS[0]!.text, { quotaExhausted: true })
    expect(run.classification.role).toBe('complex')
    expect(run.author).toMatchObject({ accessId: 'google-ai-pro', family: writer })
    expect(run.steps.filter((s) => s.route?.pool === empty)).toEqual([])
    // Only one family is left, so nothing independent can review.
    expect(run).toMatchObject({ status: 'completed', usedFallback: true, independentReview: false, reviewer: { id: run.author!.id } })
    expect(run.steps.find((s) => s.kind === 'review')!.detail).toContain('the same model reviews it in a fresh context. Check the result yourself too.')
  })

  it('backs up a role with a quota that can hold its work', () => {
    // Opus 5.5 rates higher, but complex work alone overloads the small Claude quota.
    for (const other of ['claude-pro', 'chatgpt-plus']) {
      const p = plan({ harness: 'generic', goal: 'coding', accessIds: ['google-ai-pro', other] })
      for (const role of ['complex', 'coding']) {
        expect(p.assignments.find((a) => a.role === role)!.fallbacks[0]!.route.id, `${other} ${role}`).toBe('google-ai-pro/gemini-4-neon')
      }
    }
    // The bigger plan holds it, so the better fit keeps its place.
    const ultra = plan({ harness: 'generic', goal: 'coding', accessIds: ['google-ai-ultra', 'claude-pro'] })
    expect(ultra.assignments.find((a) => a.role === 'complex')!.fallbacks[0]!.route.id).toBe('google-ai-ultra/claude-opus-5-5')
  })

  it('names each quota on its own line in the exported instructions', () => {
    const { content } = buildExportArtifacts(plan()).instructions
    const lines = content.split('### On quota errors')[1]!.split('\n').filter((l) => l.startsWith('- Google AI Pro'))
    expect(lines).toHaveLength(2)
    expect(lines.find((l) => l.startsWith('- Google AI Pro (Gemini models):'))).not.toContain('claude')
    expect(lines.find((l) => l.startsWith('- Google AI Pro (Claude models):'))).not.toContain('gemini')
  })

  it('lists the quota of reviewers that appear only for sensitive data', () => {
    const s = { harness: 't3-code', accessIds: ['google-ai-pro', 'copilot-pro-plus', 'chatgpt-plus', 'claude-max'], trainingOptOutIds: ['google-ai-pro'] } as const
    const { content } = buildExportArtifacts(plan({ ...s, accessIds: [...s.accessIds], trainingOptOutIds: [...s.trainingOptOutIds] })).instructions
    const quotas = content.split('### On quota errors')[1]!
    expect(quotas).toMatch(/- Google AI Pro \(Claude models\): .*claude-opus-5-5.*claude-sonnet-5-5/)
  })

  it('leaves the free Google plan and Copilot on a single quota', () => {
    for (const id of ['antigravity-free', 'copilot-pro-plus']) {
      expect(new Set(plan({ accessIds: [id], harness: 'generic' }).reviewCandidates.map((r) => r.pool))).toEqual(new Set([id]))
    }
    expect(new Set(plan().reviewCandidates.map((r) => r.pool))).toEqual(new Set(['google-ai-pro', CLAUDE]))
  })
})

describe('neutral defaults', () => {
  it('start from a harness that the example stack already includes', () => {
    expect(DEFAULT_SELECTION.harness).toBe('claude-code')
    expect(DEFAULT_SELECTION.accessIds).toEqual(['claude-pro', 'chatgpt-plus', 'google-ai-pro'])
  })

  it('never need a manual handoff or a multi-provider tool to run', () => {
    for (const { id, selection } of EXAMPLES) {
      expect(optimize(selection).diagnostics.enforceableCount.byDispatch.manual, id).toBe(0)
      expect(selection.harness, id).not.toBe('t3-code')
    }
  })
})

/** Stacks that people actually own. Harness-neutral: Generic lets any route orchestrate. */
describe('common stacks', () => {
  const plan = (...accessIds: string[]) => optimize(select({ harness: 'generic', accessIds }))
  const primary = (p: OrchestrationPlan, role: string) => p.assignments.find((a) => a.role === role)!.primary
  const accesses = (p: OrchestrationPlan) => new Set(p.assignments.map((a) => a.primary.accessId))
  const FLAGSHIPS = ['claude-opus-5-6', 'claude-fable-5-2', 'claude-opus-5-5', 'gpt-6.3-astra', 'gemini-4-neon', 'gemini-4-carbon']

  it.each([
    ['chatgpt-plus', 'claude-pro'],
    ['claude-pro', 'copilot-pro'],
    ['google-ai-pro', 'chatgpt-plus'],
    ['claude-pro', 'google-ai-pro'],
  ])('%s + %s: uses every subscription, reviews across families and keeps flagships off mechanical work', (...ids) => {
    const p = plan(...ids)
    expect([...accesses(p)].sort()).toEqual([...ids].sort())
    expect(p.review.every((r) => r.independent)).toBe(true)
    expect(p.review.filter((r) => r.weak).map((r) => r.authorFamily)).toEqual(ids.includes('copilot-pro') ? ['anthropic'] : [])
    expect(FLAGSHIPS).not.toContain(primary(p, 'mechanical').modelId)
  })

  it.each([
    ['claude-pro', 'chatgpt-plus', 'google-ai-pro'],
    ['claude-max', 'chatgpt-pro', 'google-ai-ultra'],
  ])('%s + %s + %s: Claude and GPT back each other up on demanding work', (claude, gpt, google) => {
    const p = plan(claude, gpt, google)
    expect([...accesses(p)].sort()).toEqual([claude, gpt, google].sort())
    const opus = `${claude}/claude-opus-5-6`
    const astra = `${gpt}/gpt-6.3-astra`
    for (const [role, first, backup] of [['complex', opus, astra], ['design', astra, opus]]) {
      const a = p.assignments.find((x) => x.role === role)!
      expect(a.primary.id, role).toBe(first)
      expect(a.fallbacks[0]!.route.id, role).toBe(backup)
    }
    expect(p.review.every((r) => r.independent && !r.weak)).toBe(true)
    expect(p.review.some((r) => r.reviewers.some((x) => x.accessId === claude))).toBe(true)
    expect(FLAGSHIPS).not.toContain(primary(p, 'mechanical').modelId)
  })

  it.each(['google-ai-pro', 'google-ai-ultra', 'copilot-pro', 'copilot-pro-plus', 'copilot-max'])(
    '%s alone: reviews across families inside one subscription',
    (id) => {
      const p = plan(id)
      expect(p.diagnostics.status).toBe('ready')
      expect(p.review.every((r) => r.independent && !r.weak)).toBe(true)
    },
  )

  it('a subscription plus an API: does not pay for mechanical work that the subscription covers', () => {
    expect(primary(plan('claude-pro', 'openai-api'), 'mechanical').accessId).toBe('claude-pro')
  })

  it('a cloud subscription plus a local model: the cloud model writes and the local one only reviews', () => {
    const p = plan('claude-pro', 'local-muse-glimmer')
    expect(p.assignments.every((a) => ACCESS_BY_ID.get(a.primary.accessId)!.kind === 'subscription')).toBe(true)
    expect(p.review.find((r) => r.authorFamily === 'anthropic')!.reviewers[0]!.accessId).toBe('local-muse-glimmer')
  })

  it('two free tiers: shares the work between both quotas', () => {
    expect(accesses(plan('antigravity-free', 'opencode-free')).size).toBe(2)
  })

  it('Mistral alone: prefers Mistral 5 to the older and pricier models, and Nano for light work only', () => {
    const light = plan('mistral-api').assignments.filter((a) => a.primary.modelId === 'mistral-5-nano').map((a) => a.role)
    expect(new Set(plan('mistral-api').assignments.map((a) => a.primary.modelId))).toEqual(new Set(['mistral-5-flash', 'mistral-5-nano']))
    expect(light).toEqual(['mechanical'])
  })
})

describe('harness dispatch', () => {
  const stack = ['claude-max', 'chatgpt-plus', 'google-ai-pro']
  const plan = (harness: HarnessId, accessIds = stack) => optimize(select({ harness, accessIds }))

  it('counts what each harness can launch', () => {
    const counts = (h: HarnessId) => plan(h).diagnostics.enforceableCount.byDispatch
    expect(counts('t3-code')).toEqual({ native: 8, 'external-cli': 0, manual: 0 })
    expect(counts('generic')).toEqual({ native: 0, 'external-cli': 0, manual: 8 })
    expect(counts('cursor')).toEqual({ native: 0, 'external-cli': 8, manual: 0 })
    for (const h of ['claude-code', 'antigravity'] as const) {
      expect(counts(h).native).toBeGreaterThan(0)
      expect(counts(h)['external-cli']).toBeGreaterThan(0)
      expect(counts(h).manual).toBe(0)
    }
  })

  it('warns about manual handoffs only where they exist', () => {
    const warns = (h: HarnessId) => plan(h).diagnostics.warnings.some((w) => w.code === 'MANUAL_DISPATCH')
    expect(warns('generic')).toBe(true)
    expect(warns('t3-code')).toBe(false)
  })

  it('runs the orchestrator on a route that the harness hosts', () => {
    const family = (h: HarnessId) => plan(h).assignments.find((a) => a.role === 'orchestrator')!.primary.family
    expect(family('claude-code')).toBe('anthropic')
    expect(family('antigravity')).toBe('google')
    const impossible = plan('claude-code', ['chatgpt-plus'])
    expect(impossible.uncovered.map((u) => u.role)).toEqual(['orchestrator'])
    expect(impossible.diagnostics.status).toBe('draft')
  })

  it('keys dispatch by access: Claude through Copilot is not native in Claude Code', () => {
    const routes = plan('claude-code', ['claude-pro', 'copilot-pro']).reviewCandidates.filter((r) => r.modelId === 'claude-sonnet-5-5')
    expect(Object.fromEntries(routes.map((r) => [r.accessId, r.dispatch]))).toEqual({ 'claude-pro': 'native', 'copilot-pro': 'external-cli' })
  })
})

describe('classifier', () => {
  it('routes every sample task to the expected role', () => {
    expect(Object.fromEntries(SAMPLE_TASKS.map((t) => [t.id, classifyTask(t.text).role]))).toEqual({
      'concurrency-bug': 'complex',
      'add-feature': 'coding',
      'checkout-design': 'design',
      'summarize-document': 'research',
      announcement: 'writing',
      'storage-decision': 'architecture',
      'bulk-rename': 'mechanical',
      'vague-request': 'orchestrator',
    })
  })

  it('shows the matched terms and triages when unsure', () => {
    expect(classifyTask('Fix the DEADLOCK in the worker').matchedTerms).toEqual([{ term: 'deadlock', role: 'complex', weight: 6 }])
    for (const text of ['', 'hello', 'x'.repeat(50_000)]) {
      expect(classifyTask(text)).toMatchObject({ role: 'orchestrator', triaged: true, confidence: 'low' })
    }
  })

  it('matches whole words only', () => {
    expect(classifyTask('Build the suite from the guide').matchedTerms.map((m) => m.term)).toEqual(['build'])
  })
})

describe('simulator', () => {
  const task = SAMPLE_TASKS[0]!.text
  const plan = optimize({ ...preset('balanced-team'), harness: 't3-code' })
  const complex = plan.assignments.find((a) => a.role === 'complex')!

  it('classifies, executes, reviews across families and returns', () => {
    const run = simulate(plan, task)
    expect(run.steps.map((s) => s.kind)).toEqual(['classify', 'execute', 'review', 'return'])
    expect(run.steps.map((s) => s.index)).toEqual([1, 2, 3, 4])
    expect(run).toMatchObject({ status: 'completed', usedFallback: false, independentReview: true })
    expect(run.author).toEqual(complex.primary)
  })

  it('moves the Claude Code orchestrator to another Claude model in an outage, but not on an empty quota', () => {
    const plan = optimize(preset('balanced-team'))
    expect(simulate(plan, task, { primaryUnavailable: true })).toMatchObject({ status: 'completed', orchestrator: { id: 'claude-pro/claude-opus-5-5' } })
    expect(simulate(plan, task, { quotaExhausted: true })).toMatchObject({
      status: 'blocked', orchestrator: null, steps: [{ detail: expect.stringContaining('skipped until the reset, and the user is told') }],
    })
  })

  it('reviews only critical work, or what the user asks for, like the export', () => {
    for (const { id, text } of SAMPLE_TASKS) {
      const critical = ['concurrency-bug', 'announcement'].includes(id)
      expect(simulate(plan, text).reviewNeeded, id).toBe(critical)
      expect(simulate(plan, text, { reviewRequested: true }).steps.some((s) => s.kind === 'review'), id).toBe(true)
    }
    const run = simulate(plan, SAMPLE_TASKS.find((t) => t.id === 'add-feature')!.text)
    expect(run).toMatchObject({ status: 'completed', reviewer: null })
    expect(run.steps.map((s) => s.kind)).toEqual(['classify', 'execute', 'return'])
    expect(run.steps.at(-1)!.detail).toContain('a passing test is enough')
  })

  it('primaryUnavailable activates the fallback and changes the reviewer to match', () => {
    const run = simulate(plan, task, { primaryUnavailable: true })
    expect(run.steps.map((s) => s.kind)).toEqual(['classify', 'reroute', 'execute', 'review', 'return'])
    expect(run.author).toEqual(complex.fallbacks[0]!.route)
    expect(run.reviewer!.family).not.toBe(run.author!.family)
    expect(run.reviewer!.id).not.toBe(complex.primary.id)
  })

  it('quotaExhausted skips the whole pool, for the orchestrator and the reviewer too', () => {
    const pool = 'claude-max'
    const shared = optimize(select({ accessIds: [pool, 'chatgpt-plus', 'google-ai-pro'], pinnedRoutes: { orchestrator: 'claude-max/claude-fable-5-2', complex: 'claude-max/claude-opus-5-5' } }))
    expect(shared.assignments.find((a) => a.role === 'orchestrator')!.primary.pool).toBe(pool)
    const run = simulate(shared, task, { quotaExhausted: true })
    expect(run.status).toBe('completed')
    expect(run.steps.filter((s) => s.route?.pool === pool)).toEqual([])
    expect(run.steps[0]!.detail).toContain('takes over as orchestrator')
    // An outage of one route leaves the rest of the pool usable.
    expect(simulate(shared, task, { primaryUnavailable: true }).orchestrator!.pool).toBe(pool)
  })

  it('sensitiveInput keeps every step inside the protected lane', () => {
    const s = select({ accessIds: ['claude-max', 'chatgpt-plus', 'google-ai-pro'], trainingOptOutIds: ['claude-max', 'google-ai-pro'] })
    const mixed = optimize(s)
    const lane = new Set(mixed.protectedLane.map((r) => r.id))
    for (const { text } of SAMPLE_TASKS) {
      for (const quotaExhausted of [false, true]) {
        const run = simulate(mixed, text, { sensitiveInput: true, quotaExhausted })
        expect(run.steps.filter((x) => x.route && !lane.has(x.route.id))).toEqual([])
      }
    }
    expect(simulate(mixed, task, { sensitiveInput: true })).toMatchObject({ status: 'completed', independentReview: true })
  })

  it('stops instead of leaking when no route is protected', () => {
    const run = simulate(plan, task, { sensitiveInput: true })
    expect(plan.protectedLane).toEqual([])
    expect(run).toMatchObject({ status: 'blocked', orchestrator: null, author: null })
    expect(run.steps.map((s) => s.kind)).toEqual(['blocked'])
  })

  it('falls back to the same family in a fresh context, and has the user check the result', () => {
    const run = simulate(optimize(select({ accessIds: ['claude-max'] })), task)
    expect(run).toMatchObject({ status: 'completed', independentReview: false, reviewer: { family: 'anthropic' } })
    expect(run.steps.find((s) => s.kind === 'review')!.detail).toMatch(/in a fresh context\. Check the result yourself too\.$/)
  })

  it('says when a pay-per-use fallback needs approval', () => {
    const paid = optimize(select({ accessIds: ['claude-max', 'openai-api'] }))
    const step = simulate(paid, task, { quotaExhausted: true }).steps.find((s) => s.kind === 'reroute')!
    expect(step.route!.accessId).toBe('openai-api')
    expect(step.detail).toContain('asks first')
  })
})
