import { useState, type CSSProperties } from 'react'
import { ArrowRight, ArrowUpRight, Search } from 'lucide-react'
import { ACCESSES, GOALS, HARNESSES, MODEL_BY_ID } from './catalog'
import { buildContext } from './engine/context'
import { isEligible } from './engine/eligibility'
import { FamilyMark } from './FamilyMark'
import { sortFamilies, wellDye } from './hydraulic/dyes'
import type { Light } from './hydraulic/lighting'
import { StartWordmark } from './hydraulic/StartWordmark'
import type { AccessKind, GoalId, UserSelection } from './types'
import './start.css'

const hints: Record<GoalId, string> = {
  'all-round': 'Balance skills across tasks.',
  coding: 'Prioritize implementation and code review.',
  design: 'Focus on interfaces and usability.',
  research: 'Compare sources and verify findings.',
  writing: 'Write clearly from reliable sources.',
  privacy: 'Review data sharing settings in Schematic.',
  budget: 'Favor lighter models and lower effort.',
}

const groups: [AccessKind, string][] = [
  ['subscription', 'Subscriptions'],
  ['api', 'Direct APIs'],
  ['free', 'Free tiers'],
  ['local', 'Local models'],
]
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
  onChange: (selection: UserSelection) => void
  example: boolean
  shared: boolean
  explore: () => void
  build: (selection: UserSelection) => void
}

export function Start({ light, selection, onChange, example, shared, explore, build }: Props) {
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<AccessKind | 'all'>('all')
  const { accessIds, customModels, goal, harness } = selection
  const term = query.trim().toLowerCase()
  const matches = options.filter((a) => a.search.includes(term) && (category === 'all' || a.kind === category))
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
          <div className="start-steps">
            <div>
              <h2 id="goal-step">
                <i>01 /</i> Pick your primary goal
              </h2>
              <div className="goals" role="radiogroup" aria-labelledby="goal-step">
                {GOALS.map((g) => (
                  <label key={g.id}>
                    <input
                      type="radio"
                      name="goal"
                      aria-label={g.label}
                      aria-describedby={`hint-${g.id}`}
                      checked={goal === g.id}
                      onChange={() => onChange({ ...selection, goal: g.id })}
                    />
                    <span>
                      {g.label}
                      <small id={`hint-${g.id}`}>{hints[g.id]}</small>
                    </span>
                  </label>
                ))}
              </div>
              <label className="start-harness">
                Where do you run agents?
                <select
                  value={harness}
                  onChange={(e) =>
                    onChange({ ...selection, harness: e.target.value as UserSelection['harness'] })
                  }
                >
                  {HARNESSES.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.label}
                      {h.id === 'generic' && ' (manual)'}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div>
              <div className="access-heading">
                <h2>
                  <i>02 /</i> Check what you own
                </h2>
                <div className="search">
                  <Search />
                  <input
                    type="search"
                    aria-label="Filter access"
                    placeholder="Find a plan, provider or model"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </div>
              </div>
              <div className="tabs" role="group" aria-label="Filter by category">
                {([['all', 'All'], ...groups] as const).map(([kind, title]) => (
                  <button key={kind} aria-pressed={category === kind} onClick={() => setCategory(kind)}>
                    {title}
                  </button>
                ))}
              </div>
              {customModels.length > 0 && (
                <p>Also included from Schematic: {customModels.map((m) => m.id).join(', ')}</p>
              )}
              {matches.length === 0 && (
                <p>
                  No matching access.{' '}
                  <button
                    onClick={() => {
                      setQuery('')
                      setCategory('all')
                    }}
                  >
                    Clear filters
                  </button>
                </p>
              )}
              {groups.map(([kind, title]) => {
                const items = matches.filter((a) => a.kind === kind)
                if (!items.length) return null
                return (
                  <div className="access-group" key={kind}>
                    <h3>
                      {title}
                      {kind === 'api' && <small>No API keys needed</small>}
                    </h3>
                    <div className="cards">
                      {items.map(({ id, label, names, families: dyes, price }) => (
                        <label key={id} style={{ '--dye': wellDye(dyes) } as CSSProperties}>
                          <input
                            type="checkbox"
                            aria-label={label}
                            aria-describedby={`models-${id}`}
                            checked={accessIds.includes(id)}
                            onChange={(e) =>
                              onChange({
                                ...selection,
                                accessIds: e.target.checked
                                  ? [...accessIds, id]
                                  : accessIds.filter((a) => a !== id),
                              })
                            }
                          />
                          <span className="card">
                            <span className="card-title">
                              <b>{label}</b>
                              <small className="price">{price}</small>
                            </span>
                            <span className="card-marks">
                              {dyes.map((f) => (
                                <FamilyMark key={f} family={f} />
                              ))}
                            </span>
                            <small id={`models-${id}`} className="card-models">
                              {names.map((name, i) => (
                                <span key={name}>
                                  <span className="model-name">
                                    {name}
                                    {i < names.length - 1 && ' ·'}
                                  </span>{' '}
                                </span>
                              ))}
                            </small>
                          </span>
                        </label>
                      ))}
                    </div>
                  </div>
                )
              })}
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
          <button className="primary" disabled={!models} onClick={() => build(selection)}>
            Build orchestration <ArrowRight />
          </button>
        </div>
      </div>
    </main>
  )
}
