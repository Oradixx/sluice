import { AUTHOR_ROLE_IDS } from '../catalog/index.ts'
import type { AuthorRoleId, Confidence, MatchedTerm, TaskClassification } from '../types.ts'

type SpecialistId = Exclude<AuthorRoleId, 'orchestrator'>

/** Transparent keyword weights. No model call: the same text always classifies the same way. */
const TERMS: Record<SpecialistId, Record<string, number>> = {
  research: {
    research: 4, summarize: 4, summary: 3, compare: 2, sources: 3, investigate: 2, survey: 3, literature: 4,
    'long document': 4, report: 2, pdf: 2, analyze: 2, 'find out': 2, 'look up': 3, transcript: 3, papers: 3,
  },
  coding: {
    implement: 4, 'add a feature': 4, feature: 2, endpoint: 3, api: 2, bug: 2, fix: 2, function: 2, component: 2,
    code: 2, script: 2, 'unit test': 2, integrate: 2, build: 1, query: 2,
  },
  complex: {
    'race condition': 6, concurrency: 6, deadlock: 6, intermittent: 4, 'root cause': 4, 'memory leak': 6, flaky: 4,
    distributed: 3, refactor: 3, migration: 4, migrate: 4, 'across modules': 4, performance: 3, 'data format': 4, security: 3,
  },
  design: {
    design: 3, ui: 4, ux: 4, layout: 4, mockup: 4, wireframe: 4, 'visual hierarchy': 4, css: 3, styling: 4, flow: 1,
    'landing page': 4, prototype: 3, accessibility: 2, typography: 4, checkout: 1, mobile: 1,
  },
  architecture: {
    architecture: 5, 'system design': 6, 'trade-off': 4, scalability: 4, scale: 2, 'multi-region': 3, schema: 3,
    'design doc': 5, rfc: 5, 'technical decision': 5, infrastructure: 3, storage: 2,
  },
  writing: {
    write: 2, 'blog post': 5, announcement: 4, announcing: 4, article: 5, documentation: 4, readme: 4, newsletter: 5,
    email: 4, copy: 2, proofread: 5, translate: 4, 'release notes': 5, essay: 5,
  },
  mechanical: {
    rename: 5, format: 2, formatting: 3, everywhere: 3, boilerplate: 5, 'bulk edit': 5, 'find and replace': 5,
    lint: 4, 'sort imports': 5, typo: 4, 'bump version': 5, cleanup: 2,
  },
}

const MIN_SCORE = 3
const MIN_MARGIN = 1

const escape = (term: string): string => term.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&')
const matcher = (term: string): RegExp => new RegExp(`(?<![a-z0-9])${escape(term)}(?:s|es|d|ed|ing)?(?![a-z0-9])`)
const RULES = AUTHOR_ROLE_IDS.filter((r): r is SpecialistId => r !== 'orchestrator').flatMap((role) =>
  Object.entries(TERMS[role]).map(([term, weight]) => ({ role, term, weight, pattern: matcher(term) })),
)

export function classifyTask(task: string): TaskClassification {
  const text = task.toLowerCase().replace(/\s+/g, ' ')
  const matches: MatchedTerm[] = RULES.filter((rule) => rule.pattern.test(text)).map(({ term, role, weight }) => ({ term, role, weight }))

  const scores = AUTHOR_ROLE_IDS.map((role) => ({
    role,
    score: matches.filter((m) => m.role === role).reduce((sum, m) => sum + m.weight, 0),
  })).sort((a, b) => b.score - a.score) // stable: ties keep catalog order
  const [first, second] = [scores[0]!, scores[1]!]
  const margin = first.score - second.score

  // Unsure: the orchestrator triages instead of guessing.
  if (first.score < MIN_SCORE || margin < MIN_MARGIN) {
    return { role: 'orchestrator', confidence: 'low', triaged: true, matchedTerms: matches }
  }
  const confidence: Confidence = first.score >= 5 && margin >= 3 ? 'high' : 'medium'
  return {
    role: first.role,
    confidence,
    triaged: false,
    matchedTerms: matches.filter((m) => m.role === first.role).sort((a, b) => b.weight - a.weight),
  }
}
