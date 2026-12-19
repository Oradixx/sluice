import { useState } from 'react'
import { ChevronRight, Plus, Search, X } from 'lucide-react'
import {
  GOALS,
  HARNESSES,
  HARNESS_BY_ID,
  PROVIDERS,
  PRESETS,
  ACCESSES,
  MODEL_BY_ID,
  customKey,
  dispatchRule,
  isSafeModelId,
  MAX_CUSTOM_MODELS,
  DIMS,
} from './catalog'
import { DISPATCH_LABEL } from './engine'
import type { UserSelection, CustomModelSpec } from './types'

export type ConfigProps = { s: UserSelection; update: (patch: Partial<UserSelection>, label: string) => void }
export function Presets({ update }: Pick<ConfigProps, 'update'>) {
  return (
    <select
      aria-label="Presets"
      value=""
      onChange={(e) => {
        const p = PRESETS.find((x) => x.id === e.target.value)!
        update(p.selection, p.label)
      }}
    >
      <option value="" disabled>
        Presets
      </option>
      {PRESETS.map((p) => (
        <option key={p.id} value={p.id}>
          {p.label}
        </option>
      ))}
    </select>
  )
}
function Custom({ s, update }: ConfigProps) {
  const [error, setError] = useState('')
  return (
    <details>
      <summary>
        <Plus />
        Add custom model
      </summary>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          const form = event.currentTarget,
            data = Object.fromEntries(new FormData(form)),
            id = String(data.id)
          if (!isSafeModelId(id) || s.customModels.some((m) => m.id === id))
            return setError('Use a unique ID with 1–80 letters, digits or . _ : / # -')
          const model: CustomModelSpec = {
            id,
            kind: data.kind as CustomModelSpec['kind'],
            family: data.family as CustomModelSpec['family'],
            contextTokens: Number(data.context),
            trainsOnData: data.kind !== 'local' && data.optOut ? 'opt-out' : 'unknown',
            capabilities: Object.fromEntries(
              DIMS.map((d) => [d, Number(data[d])]),
            ) as CustomModelSpec['capabilities'],
          }
          update({ customModels: [...s.customModels, model] }, 'Added ' + id)
          form.reset()
          setError('')
        }}
      >
        <input name="id" aria-label="Model ID" required placeholder="Model ID" />
        <label>
          Access
          <select name="kind">
            {['local', 'api', 'free', 'subscription'].map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </label>
        <label>
          Family
          <select name="family">
            {['other', 'anthropic', 'openai', 'google', 'mistral', 'deepseek', 'qwen', 'meta'].map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </label>
        <label>
          Context tokens
          <input type="number" name="context" min="1024" max="20000000" required defaultValue="65536" />
        </label>
        <label>
          <input type="checkbox" name="optOut" />
          This cloud provider offers a training opt-out
        </label>
        <p>Confirm opt-outs under Constraints. Other cloud policies stay unknown.</p>
        <p>Rate each capability from 1 to 5.</p>
        {DIMS.map((d) => (
          <label key={d}>
            {d}
            <input name={d} type="number" min="1" max="5" defaultValue="3" required />
          </label>
        ))}
        {error && <p role="alert">{error}</p>}
        <button disabled={s.customModels.length >= MAX_CUSTOM_MODELS} className="primary">
          Add model
        </button>
      </form>
    </details>
  )
}
export function Configure({ s, update, close, modal }: ConfigProps & { modal: boolean; close: () => void }) {
  const [q, search] = useState('')
  const goal = GOALS.find((g) => g.id === s.goal)!
  const rank = { standard: 0, 'no-training': 1, 'local-only': 2 }
  const suggested = { ...goal.suggested }
  if (suggested.privacy && rank[s.privacy] >= rank[suggested.privacy]) delete suggested.privacy
  if (suggested.budget === s.budget) delete suggested.budget
  const optOuts = [
    ...ACCESSES.filter((a) => a.trainsOnData === 'opt-out' && s.accessIds.includes(a.id)),
    ...s.customModels
      .filter((m) => m.trainsOnData === 'opt-out')
      .map((m) => ({ id: customKey(m.id), label: m.id })),
  ]
  function toggle(key: 'accessIds' | 'trainingOptOutIds', id: string, name: string) {
    const ids = s[key],
      remove = ids.includes(id)
    update(
      { [key]: remove ? ids.filter((x) => x !== id) : [...ids, id] },
      (remove ? 'Removed ' : 'Enabled ') + name,
    )
  }
  const providers = PROVIDERS.map((p) => ({
    ...p,
    accesses: p.accesses.filter((a) =>
      [p.label, a.label, a.kind, ...a.models.flatMap((m) => [m.modelId, MODEL_BY_ID.get(m.modelId)?.label])]
        .join(' ')
        .toLowerCase()
        .includes(q.toLowerCase()),
    ),
  })).filter((p) => p.accesses.length)
  return (
    <aside
      className="config"
      aria-label="Configure"
      role={modal ? 'dialog' : undefined}
      aria-modal={modal || undefined}
    >
      <div className="row">
        <h2>Configure</h2>
        <Presets update={update} />
        <button className="compact" aria-label="Close configuration" onClick={close}>
          <X />
        </button>
      </div>
      <section>
        <h3>
          <i>01 /</i> Goal
        </h3>
        <select
          aria-label="Goal"
          value={s.goal}
          onChange={(e) =>
            update({ goal: e.target.value as UserSelection['goal'] }, e.target.selectedOptions[0].text)
          }
        >
          {GOALS.map((g) => (
            <option key={g.id} value={g.id}>
              {g.label}
            </option>
          ))}
        </select>
        <p>{goal.description}</p>
        {Object.keys(suggested).length > 0 && (
          <button className="soft" onClick={() => update(suggested, 'Applied suggested constraints')}>
            Apply suggested constraints · {Object.values(suggested).join(', ')}
          </button>
        )}
      </section>
      <section>
        <h3>
          <i>02 /</i> Agent harness
        </h3>
        <select
          aria-label="Agent harness"
          value={s.harness}
          onChange={(e) =>
            update({ harness: e.target.value as UserSelection['harness'] }, e.target.selectedOptions[0].text)
          }
        >
          {HARNESSES.map((h) => (
            <option key={h.id} value={h.id}>
              {h.label}
            </option>
          ))}
        </select>
        <p>{HARNESS_BY_ID[s.harness].description}</p>
      </section>
      <section>
        <h3>
          <i>03 /</i> Your stack <small>{s.accessIds.length + s.customModels.length} selected</small>
        </h3>
        <div className="search">
          <Search />
          <input
            type="search"
            placeholder="Find providers or models"
            aria-label="Search stack"
            value={q}
            onChange={(e) => search(e.target.value)}
          />
        </div>
        {providers.length === 0 && <p>No matching access.</p>}
        {providers.map((p) => {
          const selected = p.accesses.filter((a) => s.accessIds.includes(a.id))
          return (
            <details key={p.id + Boolean(q)} open={!!q}>
              <summary>
                <ChevronRight />
                {p.label}
                <small>{selected.map((a) => a.label).join(', ')}</small>
              </summary>
              {p.accesses.map((a) => (
                <label key={a.id}>
                  <input
                    type="checkbox"
                    checked={s.accessIds.includes(a.id)}
                    onChange={() => toggle('accessIds', a.id, a.label)}
                  />
                  <span>
                    {a.label}
                    <small>
                      {
                        {
                          subscription: 'Subscription',
                          api: 'I have API access',
                          free: 'Free tier',
                          local: 'Local model',
                        }[a.kind]
                      }{' '}
                      · {a.price} · {DISPATCH_LABEL[dispatchRule(s.harness, a.id).dispatch]}
                    </small>
                  </span>
                </label>
              ))}
            </details>
          )
        })}
        {s.customModels.map((m) => (
          <button
            key={m.id}
            aria-label={'Remove ' + m.id}
            onClick={() =>
              update(
                {
                  customModels: s.customModels.filter((x) => x !== m),
                  trainingOptOutIds: s.trainingOptOutIds.filter((id) => id !== customKey(m.id)),
                },
                'Removed ' + m.id,
              )
            }
          >
            {m.id}
            <X />
          </button>
        ))}
        <Custom s={s} update={update} />
      </section>
      <section>
        <h3>
          <i>04 /</i> Constraints
        </h3>
        <label>
          Privacy
          <select
            value={s.privacy}
            onChange={(e) =>
              update({ privacy: e.target.value as UserSelection['privacy'] }, 'Privacy updated')
            }
          >
            <option value="standard">Standard</option>
            <option value="no-training">No training</option>
            <option value="local-only">Local only</option>
          </select>
        </label>
        {s.privacy !== 'local-only' && optOuts.length > 0 && (
          <div id="opt-outs" tabIndex={-1}>
            <h4>Confirm training opt-out</h4>
            {optOuts.map((a) => (
              <label key={a.id}>
                <input
                  type="checkbox"
                  checked={s.trainingOptOutIds.includes(a.id)}
                  onChange={() => toggle('trainingOptOutIds', a.id, 'opt-out confirmation')}
                />
                I opted out of training for {a.label}
              </label>
            ))}
          </div>
        )}
        <label>
          Budget
          <select
            value={s.budget}
            onChange={(e) => update({ budget: e.target.value as UserSelection['budget'] }, 'Budget updated')}
          >
            <option value="free-only">Free only</option>
            <option value="balanced">Balanced</option>
            <option value="performance">Performance</option>
          </select>
        </label>
        {(['requireIndependentReview', 'allowPaidFallback'] as const).map((k, index) => (
          <label key={k}>
            <input
              type="checkbox"
              checked={s[k]}
              onChange={() => update({ [k]: !s[k] }, 'Routing policy updated')}
            />
            {index ? 'Allow paid API fallback' : 'Require independent review'}
          </label>
        ))}
        <label>
          Max concurrent agents
          <select
            value={s.maxConcurrentAgents}
            onChange={(e) => update({ maxConcurrentAgents: +e.target.value }, 'Concurrency updated')}
          >
            {Array.from({ length: 20 }, (_, i) => (
              <option key={i}>{i + 1}</option>
            ))}
          </select>
        </label>
        <label>
          Local context length
          <select
            value={s.localContextTokens}
            onChange={(e) =>
              update(
                { localContextTokens: +e.target.value as UserSelection['localContextTokens'] },
                'Local context updated',
              )
            }
          >
            {[32, 64, 128, 256].map((n) => (
              <option key={n} value={n * 1024}>
                {n}K
              </option>
            ))}
          </select>
        </label>
      </section>
    </aside>
  )
}
