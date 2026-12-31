import { useState, type CSSProperties } from 'react'
import { ArrowRight, ArrowUpRight, Search } from 'lucide-react'
import { ACCESSES, GOALS, GOAL_BY_ID, HARNESSES, MODEL_BY_ID } from './catalog'
import { buildContext } from './engine/context'
import { isEligible } from './engine/eligibility'
import { familyLabel } from './engine'
import { dyeOf, sortFamilies, wellDye } from './hydraulic/dyes'
import type { Light } from './hydraulic/lighting'
import { StartWordmark } from './hydraulic/StartWordmark'
import type { AccessKind, GoalId, HarnessId, PrivacyMode, UserSelection } from './types'
import './start.css'

const hints: Record<GoalId, string> = {
  'all-round': 'Balance skills across tasks.',
  coding: 'Prioritize implementation and code review.',
  design: 'Focus on interfaces and usability.',
  research: 'Compare sources and verify findings.',
  writing: 'Write clearly from reliable sources.',
  privacy: 'Leaves out access that may train on your data, until you confirm your opt-outs in Schematic.',
  budget: 'Favor lighter models and lower effort.',
}

const writes = (h: (typeof HARNESSES)[number]) =>
  h.id === 'generic' ? `Writes ${h.instructionFile}. You hand work over.` : `Writes ${h.instructionFile}.`

/** One column each. Short lists share theirs. */
const columns: [AccessKind, string, string][][] = [
  [['subscription', 'Subscriptions', 'Fixed price']],
  [['api', 'Direct APIs', 'Pay per use']],
  [
    ['free', 'Free tiers', 'Limited quota'],
    ['local', 'Local models', 'Nothing leaves your machine'],
  ],
]
/** Prices that the column title already states. */
const IMPLIED = new Set(['pay per use', 'free', 'your hardware'])
const options = ACCESSES.map((access) => {
  const names = access.models.map(({ modelId }) => MODEL_BY_ID.get(modelId)!.label)
  const search = [
    access.label,
    access.providerId,
    access.kind,
    ...names,
    ...access.models.map((m) => m.modelId),
  ]
  const families = sortFamilies(access.models.map((m) => MODEL_BY_ID.get(m.modelId)!.family))
  return { ...access, names, families, search: search.join(' ').toLowerCase() }
})

type Props = {
  light: Light
  selection: UserSelection
  /** The privacy level that the Privacy goal replaced in this draft, to give it back with another goal. */
  replaced?: PrivacyMode | undefined
  onChange: (selection: UserSelection, replaced?: PrivacyMode) => void
  example: boolean
  shared: boolean
  explore: () => void
  build: (selection: UserSelection) => void
}

export function Start({ light, selection, replaced, onChange, example, shared, explore, build }: Props) {
  const [query, setQuery] = useState('')
  const { accessIds, customModels, goal, harness } = selection
  const change = (patch: Partial<UserSelection>) => onChange({ ...selection, ...patch }, replaced)
  function pickGoal(id: GoalId) {
    const current = replaced ?? selection.privacy
    const suggested = GOAL_BY_ID[id].suggested?.privacy
    const tighten = suggested && current === 'standard'
    onChange({ ...selection, goal: id, privacy: tighten ? suggested : current }, tighten ? current : undefined)
  }
  const term = query.trim().toLowerCase()
  const matches = options.filter((a) => a.search.includes(term))
  const ctx = buildContext(selection)
  const models = new Set(ctx.routes.map((r) => r.modelId)).size
  const owned = sortFamilies(ctx.routes.map((r) => r.family))
  const families = owned.length
  const reviewers = ctx.routes.filter((r) => isEligible(r, 'review', ctx))
  const independent = new Set(reviewers.map((r) => r.family)).size > 1

  return (
    <main className="start">
      <div className="start-scroll">
        <div className="start-inner">
          <div className="hero">
            <StartWordmark families={owned} light={light} />
            <div className="start-intro">
              <h1>Turn the models you already have into one team.</h1>
              <p>Sluice picks who does each job, who reviews it and who steps in when a quota runs dry.</p>
              <button onClick={explore}>
                {example ? 'Explore the balanced team preset' : 'Back to your schematic'} <ArrowUpRight />
              </button>
            </div>
          </div>
          {shared && (
            <p className="start-note">
              Building saves this shared setup. Reconfirm training opt-outs and verify custom models in
              Schematic.
            </p>
          )}
          <div className="setup-columns">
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
                      onChange={() => pickGoal(g.id)}
                    />
                    <span>
                      {g.label}
                      <small id={`hint-${g.id}`} hidden={goal !== g.id}>
                        {hints[g.id]}
                      </small>
                    </span>
                  </label>
                ))}
              </div>
            </div>
            <div>
              <h2 id="harness-step">Which harness?</h2>
              <div className="options harnesses" role="radiogroup" aria-labelledby="harness-step">
                {HARNESSES.map((h) => (
                  <label key={h.id}>
                    <input
                      type="radio"
                      name="harness"
                      aria-label={h.label}
                      aria-describedby={`writes-${h.id}`}
                      checked={harness === h.id}
                      onChange={() => change({ harness: h.id as HarnessId })}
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
            <div>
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
                      {shown.map(([kind, title, detail]) => (
                        <div className="access-group" key={kind} role="group" aria-label={title}>
                          <h3>{title}</h3>
                          <small>{detail}</small>
                          <div className="accesses">
                            {matches
                              .filter((a) => a.kind === kind)
                              .map(({ id, label, names, families: dyes, price }) => (
                                <label key={id} style={{ '--dye': wellDye(dyes) } as CSSProperties}>
                                  <input
                                    type="checkbox"
                                    aria-label={label}
                                    aria-describedby={`models-${id}`}
                                    checked={accessIds.includes(id)}
                                    onChange={(e) =>
                                      change({
                                        accessIds: e.target.checked ? [...accessIds, id] : accessIds.filter((a) => a !== id),
                                      })
                                    }
                                  />
                                  <span>
                                    <b>{label}</b>
                                    {!IMPLIED.has(price) && <small className="price">{price}</small>}
                                    <small id={`models-${id}`} className="models">
                                      {names.map((name, i) => (
                                        <span key={name}>
                                          <span className="model-name">
                                            {name}
                                            {i < names.length - 1 && ','}
                                          </span>{' '}
                                        </span>
                                      ))}
                                    </small>
                                  </span>
                                </label>
                              ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
      <div className="start-bar">
        <div className="start-inner">
          <div role="status" aria-atomic="true">
            <strong>
              {models} model{models === 1 ? '' : 's'} · {families} {families === 1 ? 'family' : 'families'}
            </strong>
            {!models ? (
              <small>Choose at least one plan, API, free tier or local model.</small>
            ) : independent ? (
              <small className="independent">Cross-family review available</small>
            ) : !reviewers.length ? (
              <small>No model meets your review constraints. Check them in Schematic.</small>
            ) : families === 1 ? (
              <small>
                Native tools can route within one family. Add another family for independent review and more
                fallback options.
              </small>
            ) : (
              <small>Current constraints limit cross-family review. Check them in Schematic.</small>
            )}
          </div>
          <div className="dyes" aria-hidden="true">
            {owned.map((f) => (
              <span key={f}>
                <i style={{ background: dyeOf(f) }} />
                {familyLabel(f)}
              </span>
            ))}
          </div>
          <button className="primary" disabled={!models} onClick={() => build(selection)}>
            Build orchestration <ArrowRight />
          </button>
        </div>
      </div>
    </main>
  )
}
