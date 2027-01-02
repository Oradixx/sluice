import { describe, expect, it } from 'vitest'
import { ACCESSES, ACCESS_BY_ID, HARNESSES, MODEL_BY_ID } from '../src/catalog/index.ts'
import { optimize } from '../src/engine/index.ts'
import { buildExportArtifacts } from '../src/exporters/index.ts'
import type { HarnessId } from '../src/types.ts'
import { custom, select } from './helpers.ts'

const stack = ['claude-max', 'chatgpt-plus', 'google-ai-pro', 'deepseek-api', 'local-qwen4']

const modelsOf = (accessId: string) => ACCESS_BY_ID.get(accessId)!.models.map((m) => m.modelId)

describe('verified catalog facts (2027-01-01)', () => {
  it('Mistral Large 4 accepts low, medium and high, and cites the Mistral reasoning docs', () => {
    const m = MODEL_BY_ID.get('mistral-large-4-0')!
    expect(m.efforts).toEqual(['low', 'medium', 'high'])
    expect(m.evidence.facts.sources.some((s) => s.includes('reasoning'))).toBe(true)
    expect(m.evidence.facts.note ?? '').not.toMatch(/assumed|not confirmed/i)
  })

  it('Mistral Vibe Pro serves Mistral 5 and Large 4, not Medium 3.5', () => {
    expect(modelsOf('mistral-vibe-pro')).toEqual(['mistral-5-flash', 'mistral-5-nano', 'mistral-large-4-0'])
  })

  it('paid Google AI plans include Claude in Antigravity, and the free plan does not', () => {
    for (const id of ['google-ai-pro', 'google-ai-ultra']) {
      expect(modelsOf(id)).toEqual(expect.arrayContaining(['gemini-4-neon', 'claude-opus-5-5', 'claude-sonnet-5-5']))
      expect(modelsOf(id)).not.toContain('claude-fable-5-2')
    }
    expect(modelsOf('antigravity-free')).toEqual(['gemini-helium', 'gemini-4-hydrogen'])
  })

  it.each(['opus', 'sonnet'])('retains the previous Claude %s with its successor', (name) => {
    const next = `claude-${name}-5-6`
    const old = `claude-${name}-5-5`
    expect(MODEL_BY_ID.get(old)?.supersededBy).toBe(next)
    expect(modelsOf('claude-pro')).toEqual(expect.arrayContaining([old, next]))
    expect(modelsOf('copilot-pro').includes(next)).toBe(name === 'sonnet')
    expect(modelsOf('copilot-pro-plus')).toContain(next)
    expect(modelsOf('google-ai-pro')).not.toContain(next)
  })

  it('Claude Pro excludes Fable, which needs usage credits there', () => {
    expect(modelsOf('claude-pro')).not.toContain('claude-fable-5-2')
    expect(modelsOf('claude-max')).toContain('claude-fable-5-2')
  })

  it('Copilot Pro has no premium model, and Pro+ and Max differ only by quota', () => {
    for (const id of ['claude-opus-5-5', 'gpt-6.3-astra', 'gpt-6.2-sol', 'gemini-4-neon']) expect(modelsOf('copilot-pro')).not.toContain(id)
    expect(modelsOf('copilot-max')).toEqual(modelsOf('copilot-pro-plus'))
    // Monthly AI credits: 1,500, 7,000 and 20,000.
    const capacity = ['copilot-pro', 'copilot-pro-plus', 'copilot-max'].map((id) => ACCESS_BY_ID.get(id)!.capacity! * 5)
    expect(capacity).toEqual([1500, 7000, 20_000])
  })

  it('local models cover two families, so local work can be reviewed independently', () => {
    const families = ACCESSES.filter((a) => a.kind === 'local').flatMap((a) => a.models.map((m) => MODEL_BY_ID.get(m.modelId)!.family))
    expect(new Set(families).size).toBeGreaterThan(1)
  })

  it('the Mistral Medium deprecation date is flagged as unconfirmed', () => {
    const m = MODEL_BY_ID.get('mistral-medium-latest')!
    expect(m.deprecated?.note).toMatch(/placeholder/)
    expect(m.evidence.facts.sources.length).toBeGreaterThan(1)
  })

  it('every harness has documentation sources, none from an unrelated vendor', () => {
    for (const h of HARNESSES.filter((x) => x.id !== 't3-code')) expect(h.sources.length).toBeGreaterThan(0)
    expect(HARNESSES.flatMap((h) => h.sources).join(' ')).not.toContain('grok.com')
  })

  it('OpenCode aliases use provider/model#variant', () => {
    const agents = buildExportArtifacts(optimize(select({ harness: 'opencode', accessIds: stack }))).files.filter((f) =>
      f.path.includes('/agents/'),
    )
    expect(agents.length).toBeGreaterThan(0)
    for (const f of agents) {
      const model = /^model: "([^"]+)"/m.exec(f.content)![1]!
      expect(model).toMatch(/^[a-z-]+\/[\w.:-]+(#(low|medium|high|max))?$/)
    }
  })
})

describe('exported model IDs and efforts are ones the provider accepts', () => {
  const exported = (harness: HarnessId, accessIds: string[], complex?: string) => {
    const plan = optimize(select({ harness, accessIds, requireIndependentReview: false, ...(complex ? { pinnedRoutes: { complex } } : {}) }))
    return buildExportArtifacts(plan).files.map((f) => f.content).join('\n')
  }

  it.each(['copilot-pro', 'copilot-pro-plus', 'copilot-max'])('%s writes Claude versions with a dot in every harness', (id) => {
    for (const { modelId } of ACCESS_BY_ID.get(id)!.models.filter((m) => m.modelId.startsWith('claude-'))) {
      const dotted = modelId.replace(/-(\d)$/, '.$1')
      for (const { id: harness } of HARNESSES) {
        // Not model IDs for Copilot: the Anthropic format example in the OpenCode notes, and agent file names.
        const text = exported(harness, [id], `${id}/${modelId}`).replace(/anthropic\/claude-sonnet-5-5#high|sluice-review-[\w-]+/g, '')
        expect(text, `${harness} ${modelId}`).toContain(dotted)
        expect(text, harness).not.toMatch(/claude-(fable|opus|sonnet|haiku)-5-\d/)
      }
    }
  })

  it('keeps the hyphen for Claude outside Copilot', () => {
    expect(exported('t3-code', ['claude-pro'])).toContain('claude-opus-5-6')
    expect(exported('antigravity', ['google-ai-pro'])).toContain('claude-opus-5-5')
  })

  it('never asks Mistral 5 Flash for medium effort', () => {
    expect(MODEL_BY_ID.get('mistral-5-flash')!.efforts).toEqual(['low', 'high', 'max'])
    const text = exported('opencode', ['mistral-api'])
    expect(text).toContain('mistral/mistral-5-flash#high')
    expect(text).not.toContain('mistral-5-flash#medium')
    expect(optimize(select({ accessIds: ['mistral-vibe-pro'] })).assignments.map((a) => a.effort)).not.toContain('medium')
  })

  it.each(HARNESSES.map((h) => h.id))('%s: uses the OpenCode name for Mistral Large 4 only when OpenCode runs it', (harness) => {
    const text = exported(harness, ['mistral-api'], 'mistral-api/mistral-large-4-0')
    if (harness === 'generic') {
      expect(text).toContain('mistral-large-4-0')
    } else {
      expect(text).toMatch(/mistral\/mistral-large-4(?!-0)/)
      expect(text).not.toContain('mistral/mistral-large-4-0')
    }
  })

  it('keeps the Mistral name for Large 4 in Vibe', () => {
    expect(exported('t3-code', ['mistral-vibe-pro'], 'mistral-vibe-pro/mistral-large-4-0')).toContain('mistral-large-4-0')
  })
})

describe('exported sluice-setup skill, all harnesses', () => {
  for (const h of HARNESSES) {
    it(`${h.id}: valid frontmatter, under 500 lines, idempotent markers, no secrets`, () => {
      const plan = optimize(select({ harness: h.id, accessIds: stack, customModels: [custom()] }))
      const { skill } = buildExportArtifacts(plan)
      const text = skill.content
      const m = /^---\n([\s\S]*?)\n---\n/.exec(text)
      expect(m).not.toBeNull()
      const fm = m![1]!
      const name = /^name: (.+)$/m.exec(fm)![1]!
      expect(name).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/)
      expect(name.length).toBeLessThanOrEqual(64)
      expect(skill.path).toContain(`${name}/SKILL.md`)
      const desc = /^description: (.+)$/m.exec(fm)![1]!
      expect(desc.length).toBeGreaterThan(0)
      expect(desc.length).toBeLessThanOrEqual(1024)
      // Only the spec's top-level keys; metadata values are strings and indented.
      for (const line of fm.split('\n').filter((l) => /^\S/.test(l))) {
        expect(line).toMatch(/^(name|description|license|compatibility|metadata|allowed-tools):/)
      }
      for (const line of fm.split('\n').filter((l) => /^\s+\S/.test(l))) expect(line).toMatch(/^ {2}[\w-]+: "[^"]*"$/)
      expect(text.split('\n').length).toBeLessThan(500)
      // Idempotence: the skill replaces start..end markers and refuses ambiguous states.
      expect(text).toContain('<!-- sluice:end -->')
      expect(text).toContain('<!-- sluice:start v1 catalog=')
      expect(text).toMatch(/replace everything from the start marker to the end marker/)
      expect(text).toMatch(/change nothing/)
      expect(text).toMatch(/Never read, print, copy or ask for credentials/)
      expect(text).not.toMatch(/sk-[A-Za-z0-9]{10,}|api[_-]?key\s*[:=]\s*\S+|BEGIN [A-Z ]*PRIVATE KEY|ghp_\w{10,}/i)
    })
  }
})
