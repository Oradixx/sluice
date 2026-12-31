import { ROUTING_ORDER } from '../catalog/index.ts'
import type { Confidence, MatchedTerm, TaskClassification } from '../types.ts'

type SpecialistId = (typeof ROUTING_ORDER)[number]

/** Transparent keyword weights, in English. No model call: the same text always classifies the same way. */
const TERMS: Record<'orchestrator' | SpecialistId, Record<string, number>> = {
  // Questions, ideas and obvious edits stay with the orchestrator, unless a stronger clue says otherwise.
  orchestrator: {
    explain: 4, 'how does': 4, 'how do': 4, 'what is': 4, 'what does': 4, 'why is': 4, 'why does': 4, 'where is': 4, 'find where': 4,
    idea: 5, brainstorm: 5, typo: 4,
  },
  research: {
    research: 4, summarize: 4, summary: 3, compare: 2, sources: 3, investigate: 2, survey: 3, literature: 4,
    'long document': 4, report: 2, pdf: 2, analyze: 2, 'find out': 2, 'look up': 3, transcript: 3, papers: 3,
  },
  coding: {
    implement: 4, 'add a feature': 4, feature: 2, endpoint: 3, api: 2, bug: 2, fix: 2, function: 3, component: 3,
    code: 2, script: 3, parse: 3, integrate: 2, build: 1, query: 2, deploy: 3, 'set up': 3,
  },
  complex: {
    'race condition': 6, concurrency: 6, deadlock: 6, intermittent: 4, 'root cause': 4, 'memory leak': 6, flaky: 4,
    distributed: 3, refactor: 3, migration: 4, migrate: 4, 'across modules': 4, performance: 3, 'data format': 4, security: 3,
    vulnerability: 4, crash: 4, debug: 3, slow: 3, optimize: 3, upgrade: 3,
  },
  design: {
    design: 3, ui: 4, ux: 4, layout: 4, mockup: 4, wireframe: 4, 'visual hierarchy': 4, css: 3, styling: 4, flow: 1,
    'landing page': 4, prototype: 3, accessibility: 2, typography: 4, checkout: 1, mobile: 1,
    'dark mode': 4, dashboard: 3, button: 3,
  },
  architecture: {
    architecture: 5, 'system design': 6, 'trade-off': 4, scalability: 4, scale: 2, 'multi-region': 3, schema: 3,
    'design doc': 5, rfc: 5, 'technical decision': 5, infrastructure: 3, storage: 2,
    'database schema': 5, 'rest api': 4, 'should we': 4,
  },
  writing: {
    write: 2, 'blog post': 5, announcement: 4, announcing: 4, article: 5, documentation: 4, readme: 4, newsletter: 5,
    email: 4, copy: 2, proofread: 5, translate: 5, 'release notes': 5, essay: 5, 'write a report': 5,
  },
  mechanical: {
    rename: 5, format: 2, formatting: 3, everywhere: 3, boilerplate: 5, 'bulk edit': 5, 'find and replace': 5,
    lint: 4, 'sort imports': 5, 'bump version': 5, cleanup: 2,
    'unit test': 3, 'add test': 3,
  },
}

/** Clues for `CRITICAL_WORK`, or for a review that the user asks for. */
const REVIEW_TERMS = [
  'security', 'vulnerability', 'vulnerabilities', 'vulnerable', 'password', 'data loss', 'data format', 'migration', 'migrate', 'backup', 'back up', 'backed up', 'backing up',
  'race condition', 'concurrency', 'concurrent', 'deadlock', 'publish', 'release', 'announcement', 'announcing', 'review',
]

const MIN_SCORE = 3

const escape = (term: string): string => term.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&')
/** "rename" also matches "renaming", which drops the final "e". */
const inflected = (term: string): string => (term.endsWith('e') ? `${escape(term.slice(0, -1))}(?:e|es|ed|ing)` : `${escape(term)}(?:s|es|ed|ing)?`)
const wholeWord = (term: string): RegExp => new RegExp(`(?<![a-z0-9])${inflected(term)}(?![a-z0-9])`)
/** Direct work is checked before the table, as in the export. */
const CHECK_ORDER = ['orchestrator', ...ROUTING_ORDER] as const
const RULES = CHECK_ORDER.flatMap((role) =>
  Object.entries(TERMS[role]).map(([term, weight]) => ({ role, term, weight, pattern: wholeWord(term) })),
)
const REVIEW_PATTERNS = REVIEW_TERMS.map(wholeWord)

const normalize = (task: string): string => task.toLowerCase().replace(/\s+/g, ' ')

/** Only a guess, like the type of work: your agent judges the task itself. */
export const looksCritical = (task: string): boolean => {
  // "data-loss" counts as "data loss".
  const text = normalize(task.replace(/-/g, ' '))
  return REVIEW_PATTERNS.some((p) => p.test(text))
}

/**
 * The strongest single clue wins, then the total: generic words such as "fix" and "bug" add
 * up in any request, and must not outweigh "race condition". A tie goes to direct work,
 * then follows `ROUTING_ORDER`, like the first matching row of the exported table.
 */
export function classifyTask(task: string): TaskClassification {
  const text = normalize(task)
  const matches: MatchedTerm[] = RULES.filter((rule) => rule.pattern.test(text)).map(({ term, role, weight }) => ({ term, role, weight }))

  const scores = CHECK_ORDER.map((role) => {
    const weights = matches.filter((m) => m.role === role).map((m) => m.weight)
    return { role, strongest: Math.max(0, ...weights), score: weights.reduce((sum, w) => sum + w, 0) }
  }).sort((a, b) => b.strongest - a.strongest || b.score - a.score) // stable: ties keep the routing order
  const [first, ...others] = scores as [(typeof scores)[number], ...typeof scores]

  // Too little to go on: the orchestrator triages instead of guessing.
  if (first.score < MIN_SCORE) {
    return { role: 'orchestrator', confidence: 'low', triaged: true, matchedTerms: matches }
  }
  const margin = first.score - Math.max(...others.map((s) => s.score))
  const confidence: Confidence = first.score >= 5 && margin >= 3 ? 'high' : 'medium'
  return {
    role: first.role,
    confidence,
    triaged: false,
    matchedTerms: matches.filter((m) => m.role === first.role).sort((a, b) => b.weight - a.weight),
  }
}
