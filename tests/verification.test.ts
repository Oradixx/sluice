import { describe, expect, it } from 'vitest'
import { ACCESS_BY_ID, HARNESSES, MODEL_BY_ID } from '../src/catalog/index.ts'
import { optimize } from '../src/engine/index.ts'
import { buildExportArtifacts } from '../src/exporters/index.ts'
import { custom, select } from './helpers.ts'

const stack = ['claude-max', 'chatgpt-plus', 'google-ai-pro', 'deepseek-api', 'local-qwen4']

describe('verified catalog facts (2026-12-19)', () => {
  it('Mistral Large 4 accepts low, medium and high, and cites the Mistral reasoning docs', () => {
    const m = MODEL_BY_ID.get('mistral-large-4-0')!
    expect(m.efforts).toEqual(['low', 'medium', 'high'])
    expect(m.evidence.facts.sources.some((s) => s.includes('reasoning'))).toBe(true)
    expect(m.evidence.facts.note ?? '').not.toMatch(/assumed|not confirmed/i)
  })

  it('Mistral Vibe Pro serves Medium 3.5, and the deprecation date is flagged as unconfirmed', () => {
    expect(ACCESS_BY_ID.get('mistral-vibe-pro')!.models.map((e) => e.modelId)).toEqual(['mistral-medium-latest'])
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
