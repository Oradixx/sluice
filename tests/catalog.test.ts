import { describe, expect, it } from 'vitest'
import { ACCESSES, ACCESS_BY_ID, CATALOG_DATE, CATALOG_STALE_AFTER_DAYS, FAMILY_IDS, MODELS, MODEL_BY_ID, SAFE_MODEL_ID_PATTERN } from '../src/catalog/index.ts'
import { OFFERS } from '../src/catalog/offers.ts'
import { decodeSelection, encodeSelection, parseSelection } from '../src/state/index.ts'
import { select } from './helpers.ts'

const offers = OFFERS.flatMap((g) => g.accesses)
const DAY = 86_400_000
const repeated = (items: string[]) => items.filter((x, i) => items.indexOf(x) !== i)
const isPage = (url: string) => /^https:\/\/[\w-]+(\.[\w-]+)+(\/|$)/.test(url)

/** What `CATALOG.md` asks of every entry. */
describe('a catalog entry', () => {
  it('says where and when it was read', () => {
    for (const group of OFFERS) {
      expect(group.checked, group.id).toMatch(/^\d{4}-\d\d-\d\d$/)
      const age = (Date.parse(CATALOG_DATE) - Date.parse(group.checked)) / DAY
      // A new catalog date vouches for everything, so it cannot outrun a provider that nobody read again.
      expect(age, `${group.id} was read on ${group.checked}`).toBeLessThanOrEqual(CATALOG_STALE_AFTER_DAYS)
      for (const o of group.accesses) {
        expect(o.sources.length, o.id).toBeGreaterThan(0)
        expect(o.sources.filter((url) => !isPage(url)), o.id).toEqual([])
        expect(ACCESS_BY_ID.get(o.id)!.evidence.asOf).toBe(group.checked)
      }
    }
    for (const m of MODELS) {
      for (const e of [m.evidence.facts, m.evidence.ratings]) {
        expect(e.sources.length, m.id).toBeGreaterThan(0)
        expect(e.sources.filter((url) => !isPage(url)), m.id).toEqual([])
        expect(e.asOf, m.id).toMatch(/^\d{4}-\d\d-\d\d$/)
      }
    }
  })

  it('has an ID and a name of its own', () => {
    expect(repeated([...OFFERS.map((g) => g.id)])).toEqual([])
    expect(repeated(OFFERS.map((g) => g.label))).toEqual([])
    expect(repeated(offers.map((o) => o.id))).toEqual([])
    expect(repeated(offers.map((o) => o.label))).toEqual([])
    expect(repeated(ACCESSES.filter((a) => a.kind === 'subscription').map((a) => `${a.plan} / ${a.tier}`))).toEqual([])
    expect(repeated(MODELS.map((m) => m.id))).toEqual([])
    expect(repeated(MODELS.map((m) => m.label))).toEqual([])
    // Links and saved plans hold 80 characters at most, without the `custom:` namespace.
    for (const id of [...offers, ...MODELS].map((x) => x.id)) expect(id).toMatch(/^[a-z0-9][a-z0-9._:-]{1,60}$/)
  })

  it('refers only to models that it serves, under one exact ID each', () => {
    for (const o of offers) {
      expect(o.models.length, o.id).toBeGreaterThan(0)
      expect(repeated(o.models), o.id).toEqual([])
      expect(o.models.filter((id) => !MODEL_BY_ID.has(id)), o.id).toEqual([])
      const named = [
        ...[o.nativeIds, o.drains, o.rates, o.modelNotes].flatMap((table) => Object.keys(table ?? {})),
        ...(o.fixedEffort ?? []),
        ...(o.separateQuotas ?? []).flatMap((q) => q.modelIds),
      ]
      // A shared table of IDs may cover more than one offer, but never a model that does not exist.
      expect(named.filter((id) => !MODEL_BY_ID.has(id)), o.id).toEqual([])
      const native = ACCESS_BY_ID.get(o.id)!.models.map((m) => m.nativeId)
      expect(repeated(native), o.id).toEqual([])
      expect(native.filter((id) => !SAFE_MODEL_ID_PATTERN.test(id)), o.id).toEqual([])
    }
  })

  it('states a price, a data policy and a quota that fit together', () => {
    for (const o of offers) {
      expect(o.price.trim(), o.id).not.toBe('')
      expect(o.trainingNote.trim(), o.id).not.toBe('')
      if (o.kind === 'subscription') expect(o.capacity, o.id).toBeGreaterThan(0)
      if (o.kind === 'api' || o.kind === 'local') expect(o.capacity, o.id).toBeNull()
      if (o.kind === 'api') expect(o.price, o.id).toBe('pay per use')
      for (const rate of Object.values(o.rates ?? {})) expect(rate, o.id).toBeGreaterThan(0)
    }
    // A generous limit is still a limit: only a local model is free of any quota.
    expect(ACCESSES.filter((a) => a.kind !== 'local' && a.models.some((m) => m.drain === 0)).map((a) => a.id)).toEqual([])
    // A bigger size of one plan never holds less.
    const amount = (price: string) => Number(/[\d.]+/.exec(price)?.[0])
    const plans = ACCESSES.filter((a) => a.kind === 'subscription' && !a.price.includes('seat'))
    for (const plan of new Set(plans.map((a) => a.plan))) {
      const sorted = plans.filter((a) => a.plan === plan).sort((a, b) => amount(a.price) - amount(b.price)).map((a) => a.capacity!)
      expect(sorted, plan).toEqual([...sorted].sort((a, b) => a - b))
    }
  })

  it('describes a model that some offer serves', () => {
    const served = new Set(offers.flatMap((o) => o.models))
    for (const m of MODELS) {
      expect(served.has(m.id), m.id).toBe(true)
      expect(FAMILY_IDS).toContain(m.family)
      expect((m.estimatedCost ?? []).filter((e) => m.taskCost?.[e] === undefined), m.id).toEqual([])
      expect(m.pricing === null, m.id).toBe(offers.every((o) => !o.models.includes(m.id) || o.kind === 'local'))
      if (m.supersededBy) expect(MODEL_BY_ID.has(m.supersededBy), m.id).toBe(true)
    }
    for (const f of FAMILY_IDS) if (f !== 'other') expect(MODELS.some((m) => m.family === f), f).toBe(true)
  })
})

/** What the last version before the large catalog could save: access, then its models. */
const RELEASED: Record<string, string[]> = {
  'claude-pro': ['claude-opus-5-6', 'claude-sonnet-5-6', 'claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'],
  'claude-max': ['claude-fable-5-2', 'claude-opus-5-6', 'claude-sonnet-5-6', 'claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'],
  'anthropic-api': ['claude-fable-5-2', 'claude-opus-5-6', 'claude-sonnet-5-6', 'claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'],
  'chatgpt-plus': ['gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6.1-terra', 'gpt-6-luna'],
  'chatgpt-pro': ['gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6.1-terra', 'gpt-6-luna'],
  'openai-api': ['gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6.1-terra', 'gpt-6-luna'],
  'google-ai-pro': ['gemini-4-carbon', 'gemini-4-neon', 'gemini-helium', 'gemini-4-hydrogen', 'claude-opus-5-5', 'claude-sonnet-5-5'],
  'google-ai-ultra': ['gemini-4-carbon', 'gemini-4-neon', 'gemini-helium', 'gemini-4-hydrogen', 'claude-opus-5-5', 'claude-sonnet-5-5'],
  'antigravity-free': ['gemini-helium', 'gemini-4-hydrogen'],
  'gemini-api': ['gemini-4-carbon', 'gemini-4-neon', 'gemini-helium', 'gemini-4-hydrogen'],
  'gemini-api-free': ['gemini-helium', 'gemini-4-hydrogen'],
  'copilot-pro': ['claude-sonnet-5-6', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'gemini-helium', 'gemini-4-hydrogen', 'gpt-6.1-terra', 'gpt-6-luna'],
  'copilot-pro-plus': ['claude-sonnet-5-6', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'gemini-helium', 'gemini-4-hydrogen', 'gpt-6.1-terra', 'gpt-6-luna', 'claude-opus-5-6', 'claude-opus-5-5', 'claude-fable-5-2', 'gpt-6.3-astra', 'gpt-6.2-sol', 'gemini-4-carbon', 'gemini-4-neon'],
  'copilot-max': ['claude-sonnet-5-6', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'gemini-helium', 'gemini-4-hydrogen', 'gpt-6.1-terra', 'gpt-6-luna', 'claude-opus-5-6', 'claude-opus-5-5', 'claude-fable-5-2', 'gpt-6.3-astra', 'gpt-6.2-sol', 'gemini-4-carbon', 'gemini-4-neon'],
  'mistral-vibe-pro': ['mistral-5-flash', 'mistral-large-4-0'],
  'mistral-api': ['mistral-5-flash', 'mistral-large-4-0', 'mistral-medium-latest'],
  'deepseek-api': ['deepseek-flash'],
  'opencode-free': ['deepseek-flash'],
  'local-muse-glimmer': ['muse-glimmer-1.5:30b'],
  'local-qwen4': ['qwen4:35b-a3b'],
  'local-qwen3.8': ['qwen3.8:27b'],
}

/** Links made by that version, and what it read back from them. */
const LINKS: [string, string, string][] = [
  [
    'every access and a pin on most roles',
    '#s=1.eyJ2IjoxLCJhY2Nlc3NJZHMiOlsiY2xhdWRlLXBybyIsImNsYXVkZS1tYXgiLCJhbnRocm9waWMtYXBpIiwiY2hhdGdwdC1wbHVzIiwiY2hhdGdwdC1wcm8iLCJvcGVuYWktYXBpIiwiZ29vZ2xlLWFpLXBybyIsImdvb2dsZS1haS11bHRyYSIsImFudGlncmF2aXR5LWZyZWUiLCJnZW1pbmktYXBpIiwiZ2VtaW5pLWFwaS1mcmVlIiwiY29waWxvdC1wcm8iLCJjb3BpbG90LXByby1wbHVzIiwiY29waWxvdC1tYXgiLCJtaXN0cmFsLXZpYmUtcHJvIiwibWlzdHJhbC1hcGkiLCJkZWVwc2Vlay1hcGkiLCJvcGVuY29kZS1mcmVlIiwibG9jYWwtbXVzZS1nbGltbWVyIiwibG9jYWwtcXdlbjQiLCJsb2NhbC1xd2VuMy44Il0sInRyYWluaW5nT3B0T3V0SWRzIjpbXSwiY3VzdG9tTW9kZWxzIjpbXSwiaGFybmVzcyI6InQzLWNvZGUiLCJidWRnZXQiOiJwZXJmb3JtYW5jZSIsInBpbm5lZFJvdXRlcyI6eyJvcmNoZXN0cmF0b3IiOiJjbGF1ZGUtbWF4L2NsYXVkZS1vcHVzLTUtNiIsInJlc2VhcmNoIjoiZ29vZ2xlLWFpLXByby9nZW1pbmktNC1jYXJib24iLCJjb2RpbmciOiJjb3BpbG90LXByby1wbHVzL2dwdC02LjItc29sIiwiY29tcGxleCI6ImNoYXRncHQtcHJvL2dwdC02LjMtYXN0cmEiLCJ3cml0aW5nIjoibWlzdHJhbC1hcGkvbWlzdHJhbC1sYXJnZS00LTAiLCJtZWNoYW5pY2FsIjoiZGVlcHNlZWstYXBpL2RlZXBzZWVrLWZsYXNoIn0sImxvY2FsQ29udGV4dFRva2VucyI6MTMxMDcyLCJyZXF1aXJlSW5kZXBlbmRlbnRSZXZpZXciOnRydWUsIm1heENvbmN1cnJlbnRBZ2VudHMiOjgsImFsbG93UGFpZEZhbGxiYWNrIjp0cnVlLCJnb2FsIjoiY29kaW5nIn0',
    '{"v":1,"accessIds":["claude-pro","claude-max","anthropic-api","chatgpt-plus","chatgpt-pro","openai-api","google-ai-pro","google-ai-ultra","antigravity-free","gemini-api","gemini-api-free","copilot-pro","copilot-pro-plus","copilot-max","mistral-vibe-pro","mistral-api","deepseek-api","opencode-free","local-muse-glimmer","local-qwen4","local-qwen3.8"],"trainingOptOutIds":[],"customModels":[],"harness":"t3-code","budget":"performance","pinnedRoutes":{"orchestrator":"claude-max/claude-opus-5-6","research":"google-ai-pro/gemini-4-carbon","coding":"copilot-pro-plus/gpt-6.2-sol","complex":"chatgpt-pro/gpt-6.3-astra","writing":"mistral-api/mistral-large-4-0","mechanical":"deepseek-api/deepseek-flash"},"localContextTokens":131072,"requireIndependentReview":true,"maxConcurrentAgents":8,"allowPaidFallback":true,"goal":"coding"}',
  ],
  [
    'a custom model',
    '#s=1.eyJ2IjoxLCJhY2Nlc3NJZHMiOlsiY2xhdWRlLXBybyIsImxvY2FsLXF3ZW40Il0sInRyYWluaW5nT3B0T3V0SWRzIjpbXSwiY3VzdG9tTW9kZWxzIjpbeyJpZCI6ImFjbWUvbW9kZWw6djEiLCJmYW1pbHkiOiJxd2VuIiwia2luZCI6ImFwaSIsImNvbnRleHRUb2tlbnMiOjMyNzY4LCJjYXBhYmlsaXRpZXMiOnsicmVhc29uaW5nIjozLCJjb2RpbmciOjQsImFnZW50aWMiOjMsImRlc2lnbiI6Miwid3JpdGluZyI6MywicmVzZWFyY2giOjMsInNwZWVkIjo1fSwidHJhaW5zT25EYXRhIjoidW5rbm93biJ9XSwiaGFybmVzcyI6ImNsYXVkZS1jb2RlIiwiYnVkZ2V0IjoiYmFsYW5jZWQiLCJwaW5uZWRSb3V0ZXMiOnsiY29kaW5nIjoiY3VzdG9tOmFjbWUvbW9kZWw6djEvY3VzdG9tOmFjbWUvbW9kZWw6djEifSwibG9jYWxDb250ZXh0VG9rZW5zIjo2NTUzNiwicmVxdWlyZUluZGVwZW5kZW50UmV2aWV3Ijp0cnVlLCJtYXhDb25jdXJyZW50QWdlbnRzIjozLCJhbGxvd1BhaWRGYWxsYmFjayI6ZmFsc2UsImdvYWwiOiJhbGwtcm91bmQifQ',
    '{"v":1,"accessIds":["claude-pro","local-qwen4"],"trainingOptOutIds":[],"customModels":[{"id":"acme/model:v1","family":"qwen","kind":"api","contextTokens":32768,"capabilities":{"reasoning":3,"coding":4,"agentic":3,"design":2,"writing":3,"research":3,"speed":5},"trainsOnData":"unknown"}],"harness":"claude-code","budget":"balanced","pinnedRoutes":{"coding":"custom:acme/model:v1/custom:acme/model:v1"},"localContextTokens":65536,"requireIndependentReview":true,"maxConcurrentAgents":3,"allowPaidFallback":false,"goal":"all-round"}',
  ],
  [
    'free tiers',
    '#s=1.eyJ2IjoxLCJhY2Nlc3NJZHMiOlsiYW50aWdyYXZpdHktZnJlZSIsIm9wZW5jb2RlLWZyZWUiLCJsb2NhbC1tdXNlLWdsaW1tZXIiXSwidHJhaW5pbmdPcHRPdXRJZHMiOltdLCJjdXN0b21Nb2RlbHMiOltdLCJoYXJuZXNzIjoiYW50aWdyYXZpdHkiLCJidWRnZXQiOiJmcmVlLW9ubHkiLCJwaW5uZWRSb3V0ZXMiOnt9LCJsb2NhbENvbnRleHRUb2tlbnMiOjY1NTM2LCJyZXF1aXJlSW5kZXBlbmRlbnRSZXZpZXciOnRydWUsIm1heENvbmN1cnJlbnRBZ2VudHMiOjMsImFsbG93UGFpZEZhbGxiYWNrIjpmYWxzZSwiZ29hbCI6ImJ1ZGdldCJ9',
    '{"v":1,"accessIds":["antigravity-free","opencode-free","local-muse-glimmer"],"trainingOptOutIds":[],"customModels":[],"harness":"antigravity","budget":"free-only","pinnedRoutes":{},"localContextTokens":65536,"requireIndependentReview":true,"maxConcurrentAgents":3,"allowPaidFallback":false,"goal":"budget"}',
  ],
]

describe('links and plans of older versions', () => {
  it('keep every access and model that they can name', () => {
    for (const [id, models] of Object.entries(RELEASED)) {
      expect(ACCESS_BY_ID.get(id)?.models.map((m) => m.modelId), id).toEqual(expect.arrayContaining(models))
    }
  })

  it.each(LINKS)('open the same, without the settings that are gone: %s', (_name, link, json) => {
    const { requireIndependentReview: _review, allowPaidFallback: _paid, goal, ...kept } = JSON.parse(json)
    const now = { ...kept, goal: goal === 'budget' ? 'all-round' : goal }
    expect(decodeSelection(link)).toEqual(now)
    expect(parseSelection(JSON.parse(json))).toEqual(now)
    expect(decodeSelection(encodeSelection(now))).toEqual(now)
  })

  it('leave room for the whole catalog', () => {
    const all = select({ accessIds: ACCESSES.map((a) => a.id) })
    expect(decodeSelection(encodeSelection(all))).toEqual(all)
  })
})
