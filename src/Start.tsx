import { useMemo, useState, type CSSProperties } from 'react'
import { ArrowRight, ArrowUpRight, Search } from 'lucide-react'
import { ACCESSES, GOALS, HARNESSES, MODEL_BY_ID, PRESETS, presetOf } from './catalog'
import { modelLabel, optimize } from './engine'
import { dyeOf, sortFamilies, wellDye } from './hydraulic/dyes'
import type { Light } from './hydraulic/lighting'
import { StartWordmark } from './hydraulic/StartWordmark'
import type { AccessKind, Family, OrchestrationPlan, Route, UserSelection } from './types'
import './start.css'

const writes = (h: (typeof HARNESSES)[number]) =>
  h.id === 'generic' ? `Writes ${h.instructionFile}. You hand work over.` : `Writes ${h.instructionFile}.`

/** One column each. Short lists share theirs. */
const columns: [AccessKind, string, string][][] = [
  [['subscription', 'Subscriptions', 'Price per month']],
  [['api', 'Direct APIs', 'Pay per use']],
  [
    ['free', 'Free tiers', 'Limited quota'],
    ['local', 'Local models', 'Nothing leaves your machine'],
  ],
]
/** What people call the models of each family. */
const LINE: Record<Family, string> = {
  anthropic: 'Claude', openai: 'GPT', google: 'Gemini', mistral: 'Mistral',
  deepseek: 'DeepSeek', meta: 'Muse', qwen: 'Qwen', other: 'Other',
}
const list = (items: string[]) => (items.length < 2 ? items.join() : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`)

const options = ACCESSES.map((access) => {
  const names = access.models.map(({ modelId }) => MODEL_BY_ID.get(modelId)!.label)
  const families = sortFamilies(access.models.map((m) => MODEL_BY_ID.get(m.modelId)!.family))
  // The provider's own models come first, whatever the order of the dyes.
  const lines = [...families].sort((a, b) => +(b === access.providerId) - +(a === access.providerId)).map((f) => LINE[f])
  const tier = access.label.lastIndexOf(' ')
  return {
    id: access.id,
    kind: access.kind,
    label: access.label,
    /** "GitHub Copilot" and "Pro+": the tiers of one plan share a row. */
    plan: access.label.slice(0, tier),
    tier: access.label.slice(tier + 1),
    price: access.price.replace(/^from (.*)\/month$/, '$1+').replace('/month', ''),
    names,
    families,
    summary:
      access.kind === 'local' ? `${names[0].match(/\d+B/)?.[0] ?? names[0]}, via Ollama` : names.length > 1 ? `${list(lines)} models` : names[0],
    search: [access.label, access.providerId, access.kind, ...names, ...access.models.map((m) => m.modelId)].join(' ').toLowerCase(),
  }
})
type Option = (typeof options)[number]

/** Who would do what. Only the roles that tell one team from another. */
function teamOf({ assignments, review }: OrchestrationPlan): [string, Route][] {
  const does = (role: string) => assignments.find((a) => a.role === role)?.primary
  const coder = does('coding')
  const reviewer = review.find((r) => r.independent && r.authorFamily === coder?.family)?.reviewers[0]
  const team: [string, Route | undefined][] = [
    ['Leads', does('orchestrator')],
    ['Codes', coder],
    ['Researches', does('research')],
    ['Reviews the code', reviewer],
  ]
  return team.filter((member): member is [string, Route] => !!member[1])
}

type Props = {
  light: Light
  selection: UserSelection
  onChange: (selection: UserSelection) => void
  example: boolean
  shared: boolean
  explore: () => void
  build: (selection: UserSelection) => void
}

export function Start({ light, selection, onChange, example, shared, explore, build }: Props) {
  const [query, setQuery] = useState('')
  const { accessIds, customModels, goal, harness } = selection
  const change = (patch: Partial<UserSelection>) => onChange({ ...selection, ...patch })
  const term = query.trim().toLowerCase()
  const matches = options.filter((a) => a.search.includes(term))
  const plan = useMemo(() => optimize(selection), [selection])
  const { rolesCovered, fallbackCoverage, warnings } = plan.diagnostics
  const blocker = warnings.find((w) => w.severity === 'critical')
  const empty = !accessIds.length && !customModels.length
  const owned = sortFamilies([
    ...options.filter((a) => accessIds.includes(a.id)).flatMap((a) => a.families),
    ...customModels.map((m) => m.family),
  ])

  const well = ({ id, label, names }: Option) => (
    <input
      type="checkbox"
      aria-label={label}
      aria-description={names.join(', ')}
      checked={accessIds.includes(id)}
      onChange={(e) => change({ accessIds: e.target.checked ? [...accessIds, id] : accessIds.filter((a) => a !== id) })}
    />
  )
  /** A search by model shows the models it found. */
  const summary = (a: Option) => a.names.filter((n) => term && n.toLowerCase().includes(term)).join(', ') || a.summary
  /** Touch screens have no tooltip, so they list the models of a checked access. */
  const models = (a: Option) => accessIds.includes(a.id) && <small className="models">{a.names.join(', ')}</small>
  const dye = (a: Option) => ({ '--dye': wellDye(a.families) }) as CSSProperties

  return (
    <main className="start">
      <div className="start-scroll">
        <div className="start-inner">
          <div className="hero">
            <StartWordmark families={owned} light={light} />
            <div className="start-intro">
              <h1>Turn the models you already have into one team.</h1>
              <p>Sluice picks who does each job, who reviews it and who steps in when a quota runs dry.</p>
              {example ? (
                <div className="typical" role="group" aria-label="Typical setups">
                  <small>Try</small>
                  {PRESETS.map((p) => (
                    <button
                      key={p.id}
                      title={p.description}
                      aria-pressed={p === presetOf(selection)}
                      onClick={() => onChange(p.selection)}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              ) : (
                <button onClick={explore}>
                  Back to your schematic <ArrowUpRight />
                </button>
              )}
            </div>
          </div>
          {shared && (
            <p className="start-note">
              Building saves this shared setup. Reconfirm training opt-outs and verify custom models in
              Schematic.
            </p>
          )}
          <div className="setup-columns">
            <div className="access">
              <div className="access-heading">
                <h2>What do you already have?</h2>
                <small>No API keys needed</small>
                <button className="link" disabled={!accessIds.length} onClick={() => change({ accessIds: [] })}>
                  Clear all
                </button>
                <div className="search">
                  <Search />
                  <input
                    type="search"
                    aria-label="Filter access"
                    placeholder="Find a plan or model"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </div>
              </div>
              {customModels.length > 0 && (
                <p>Also included from Schematic: {customModels.map((m) => m.id).join(', ')}</p>
              )}
              {matches.length === 0 && (
                <p>
                  No matching access.{' '}
                  <button className="link" onClick={() => setQuery('')}>
                    Clear search
                  </button>
                </p>
              )}
              <div className="access-columns">
                {columns.map((groups) => {
                  const shown = groups.filter(([kind]) => matches.some((a) => a.kind === kind))
                  if (!shown.length) return null
                  return (
                    <div key={groups[0][0]} className={groups[0][0]}>
                      {shown.map(([kind, title, detail]) => {
                        const found = matches.filter((a) => a.kind === kind)
                        return (
                          <div className="access-group" key={kind} role="group" aria-label={title}>
                            <h3>{title}</h3>
                            <small>{detail}</small>
                            {kind === 'subscription'
                              ? [...new Set(found.map((a) => a.plan))].map((name) => {
                                  const tiers = found.filter((a) => a.plan === name)
                                  return (
                                    <div className="plan" key={name}>
                                      <span>
                                        <b>{name}</b>
                                        <small>{summary(tiers.at(-1)!)}</small>
                                      </span>
                                      <div>
                                        {tiers.map((a) => (
                                          <label key={a.id} title={a.names.join(', ')} style={dye(a)}>
                                            {well(a)}
                                            <b>{a.tier}</b>
                                            <small>{a.price}</small>
                                          </label>
                                        ))}
                                      </div>
                                      {models(tiers.findLast((a) => accessIds.includes(a.id)) ?? tiers[0])}
                                    </div>
                                  )
                                })
                              : found.map((a) => (
                                  <label key={a.id} title={a.names.join(', ')} style={dye(a)}>
                                    {well(a)}
                                    <span>
                                      <b>{a.label.replace(/^Local | \(Ollama\)$| free tier$/g, '')}</b>
                                      <small>{summary(a)}</small>
                                      {a.names.length > 1 && models(a)}
                                    </span>
                                  </label>
                                ))}
                          </div>
                        )
                      })}
                    </div>
                  )
                })}
              </div>
            </div>
            <div>
              <h2 id="goal-step">What matters most?</h2>
              <div className="options" role="radiogroup" aria-labelledby="goal-step">
                {GOALS.map((g) => (
                  <label key={g.id}>
                    <input
                      type="radio"
                      name="goal"
                      aria-label={g.label}
                      aria-describedby={`hint-${g.id}`}
                      checked={goal === g.id}
                      onChange={() => change({ goal: g.id })}
                    />
                    <span>
                      {g.label}
                      <small id={`hint-${g.id}`}>{g.description}</small>
                    </span>
                  </label>
                ))}
              </div>
            </div>
            <div>
              <h2 id="harness-step">Where will it run?</h2>
              <div className="options harnesses" role="radiogroup" aria-labelledby="harness-step">
                {HARNESSES.map((h) => (
                  <label key={h.id}>
                    <input
                      type="radio"
                      name="harness"
                      aria-label={h.label}
                      aria-describedby={`writes-${h.id}`}
                      checked={harness === h.id}
                      onChange={() => change({ harness: h.id })}
                    />
                    <span>
                      {h.label}
                      <small id={`writes-${h.id}`} hidden={harness !== h.id}>
                        {writes(h)}
                      </small>
                    </span>
                  </label>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
      <div className="start-bar">
        <div className="start-inner">
          <div role="status" aria-atomic="true">
            <strong>{empty ? 'Your team appears here' : `${rolesCovered.count}/${rolesCovered.total} roles covered`}</strong>
            <small>
              {empty ? (
                'Check what you pay for, get for free or run yourself.'
              ) : blocker ? (
                <>
                  {blocker.message} <span>{blocker.remedy}</span>
                </>
              ) : (
                `${fallbackCoverage.count}/${fallbackCoverage.total} with a backup quota`
              )}
            </small>
          </div>
          <ul className="team" aria-label="Your team">
            {teamOf(plan).map(([does, route]) => (
              <li key={does}>
                <i style={{ background: dyeOf(route.family) }} />
                <span>
                  <small>{does}</small> <b>{modelLabel(route)}</b>
                </span>
              </li>
            ))}
          </ul>
          <button className="primary" disabled={empty} onClick={() => build(selection)}>
            Build orchestration <ArrowRight />
          </button>
        </div>
      </div>
    </main>
  )
}
