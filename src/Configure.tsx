import { Fragment, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronDown, ChevronRight, Plus, Search, X } from 'lucide-react'
import {
  FAMILIES,
  FAMILY_IDS,
  GOALS,
  GOAL_BY_ID,
  HARNESSES,
  HARNESS_BY_ID,
  PROVIDERS,
  PRESETS,
  presetOf,
  ACCESSES,
  accessFilter,
  customKey,
  dispatchRule,
  isSafeModelId,
  MAX_CUSTOM_MODELS,
  OPT_OUT,
  DIMS,
} from './catalog'
import { DISPATCH_LABEL } from './engine'
import { directEdge } from './hydraulic/geometry'
import { useFocusTrap } from './useFocusTrap'
import type { AccessKind, BudgetMode, CustomModelSpec, Provider, UserSelection } from './types'

export type ConfigProps = { s: UserSelection; update: (patch: Partial<UserSelection>, label: string) => void }
export type PanelId = 'preset' | 'goal' | 'harness' | 'stack' | 'limits'

const BUDGET: Record<BudgetMode, [label: string, effect: string]> = {
  'free-only': ['Free only', 'Never pays per use, and picks lighter models at a lower effort if you have no subscription.'],
  balanced: ['Balanced', 'Light work goes to cheaper models. Any pay-per-use backup asks you first.'],
  performance: ['Performance', 'The strongest models, even for light work. Any pay-per-use backup asks you first.'],
}
/** The safest answer first: only a local model is cleared for sensitive data without a policy. */
const CUSTOM_KIND: [AccessKind, string][] = [
  ['api', 'Pay-per-use API'],
  ['subscription', 'Subscription'],
  ['free', 'Free tier'],
  ['local', 'Local model'],
]
const DEFAULT_CONTEXT = 65536

/** The settings behind the plan, one chip each. A chip opens its panel. */
export function ConfigureChips({ s, panel, open }: { s: UserSelection; panel?: PanelId; open: (panel?: PanelId) => void }) {
  const count = s.accessIds.length + s.customModels.length
  const chips: [PanelId, string, string][] = [
    ['preset', 'Preset', presetOf(s)?.label ?? 'Custom team'],
    ['goal', 'Goal', GOAL_BY_ID[s.goal].label],
    ['harness', 'Runs in', HARNESS_BY_ID[s.harness].label],
    ['stack', 'Stack', `${count} access${count === 1 ? '' : 'es'}`],
    ['limits', 'Limits', `${BUDGET[s.budget][0]} budget`],
  ]
  return (
    <div className="chipRail" role="group" aria-label="Plan settings">
      {chips.map(([id, name, value]) => (
        <button
          key={id}
          id={'chip-' + id}
          className={'chip ' + id}
          title={`${name}: ${value}`}
          aria-haspopup="dialog"
          aria-expanded={panel === id}
          onClick={() => open(panel === id ? undefined : id)}
        >
          <span>{name}</span> <b>{value}</b>
          <ChevronDown />
        </button>
      ))}
    </div>
  )
}

const POPOVER_WIDTH = 344
/** A settings panel: under its chip, docked beside the table, or a sheet on small screens. */
function ChipPopover({
  panel,
  title,
  width,
  docked,
  close,
  children,
}: {
  panel: PanelId
  title: string
  width: number
  docked: boolean
  close: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLElement>(null)
  const [left, setLeft] = useState(24)
  useFocusTrap(ref, 'chip-' + panel, !docked)
  useLayoutEffect(() => {
    // Stops before Direct work, so the orchestrator always stays in sight.
    const chip = document.getElementById('chip-' + panel)?.offsetLeft ?? 24
    // oxlint-disable-next-line react/set-state-in-effect -- Only the laid out DOM knows where the chip is.
    setLeft(Math.max(24, Math.min(chip, directEdge(width) - POPOVER_WIDTH - 8)))
  }, [panel, width])
  return (
    <aside
      ref={ref}
      className={'popover' + (docked ? ' docked' : '')}
      style={docked ? undefined : { left, width: POPOVER_WIDTH }}
      aria-label={title}
      role="dialog"
      aria-modal={!docked || undefined}
    >
      <div className="row">
        <h2>{title}</h2>
        <button className="iconButton" aria-label="Close configuration" onClick={close}>
          <X />
        </button>
      </div>
      {children}
    </aside>
  )
}

type PanelProps = ConfigProps & {
  panel: PanelId
  width: number
  docked: boolean
  close: () => void
  query: string
  search: (query: string) => void
}
export function ConfigurePanel({ panel, width, docked, close, query, search, s, update }: PanelProps) {
  const [title, content] = {
    preset: ['Start from a team', <PresetPanel key="preset" s={s} update={update} />] as const,
    goal: ['What matters most?', <GoalPanel key="goal" s={s} update={update} />] as const,
    harness: ['Where will it run?', <HarnessPanel key="harness" s={s} update={update} />] as const,
    stack: ['Your stack', <StackPanel key="stack" s={s} update={update} query={query} search={search} />] as const,
    limits: ['Limits', <LimitsPanel key="limits" s={s} update={update} />] as const,
  }[panel]
  return (
    <ChipPopover panel={panel} title={title} width={width} docked={docked} close={close}>
      {content}
    </ChipPopover>
  )
}

function PresetPanel({ s, update }: ConfigProps) {
  const current = presetOf(s)
  return (
    <section>
      <p>Replaces your goal, harness, accesses and limits.</p>
      {PRESETS.map((p) => (
        <button key={p.id} className="pick" aria-current={p === current || undefined} onClick={() => update(p.selection, p.label)}>
          <b>{p.label}</b>
          <small>{p.description}</small>
        </button>
      ))}
    </section>
  )
}

type Option = { id: string; label: string; detail: string }
function Picks({ label, name, options, value, pick }: { label: string; name: string; options: Option[]; value: string; pick: (o: Option) => void }) {
  return (
    <div role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <label key={o.id} className="pick">
          <input
            type="radio"
            name={name}
            aria-label={o.label}
            aria-describedby={`${name}-${o.id}`}
            checked={value === o.id}
            onChange={() => pick(o)}
          />
          <span>
            <b>{o.label}</b>
            <small id={`${name}-${o.id}`}>{o.detail}</small>
          </span>
        </label>
      ))}
    </div>
  )
}

function GoalPanel({ s, update }: ConfigProps) {
  return (
    <section>
      <Picks
        label="Goal"
        name="panel-goal"
        options={GOALS.map((g) => ({ id: g.id, label: g.label, detail: g.description }))}
        value={s.goal}
        pick={(o) => update({ goal: o.id as UserSelection['goal'] }, o.label)}
      />
    </section>
  )
}

function HarnessPanel({ s, update }: ConfigProps) {
  return (
    <section>
      <Picks
        label="Agent harness"
        name="panel-harness"
        options={HARNESSES.map((h) => ({ id: h.id, label: h.label, detail: h.description }))}
        value={s.harness}
        pick={(o) => update({ harness: o.id as UserSelection['harness'] }, o.label)}
      />
    </section>
  )
}

function toggleId({ s, update }: ConfigProps, key: 'accessIds' | 'trainingOptOutIds', id: string, name: string) {
  const ids = s[key]
  const remove = ids.includes(id)
  update({ [key]: remove ? ids.filter((x) => x !== id) : [...ids, id] }, (remove ? 'Removed ' : 'Enabled ') + name)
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
            // A local model without a value of its own follows the local context length.
            ...(data.context || data.kind !== 'local' ? { contextTokens: Number(data.context) || DEFAULT_CONTEXT } : {}),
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
            {CUSTOM_KIND.map(([kind, label]) => (
              <option key={kind} value={kind}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Family
          <select name="family">
            {(['other', ...FAMILY_IDS.filter((f) => f !== 'other')] as const).map((f) => (
              <option key={f} value={f}>
                {FAMILIES[f].label}
              </option>
            ))}
          </select>
        </label>
        <p>
          Starts with average ratings, a {DEFAULT_CONTEXT / 1024}K context and an unknown data policy, so a cloud model never gets
          sensitive data.
        </p>
        {/* The browser cannot point at an invalid field in a closed section. */}
        <details onInvalidCapture={(event) => (event.currentTarget.open = true)}>
          <summary>
            <ChevronRight />
            Context, data policy and ratings
          </summary>
          <label>
            Context tokens
            <input type="number" name="context" min="1024" max="20000000" placeholder={String(DEFAULT_CONTEXT)} />
          </label>
          <p>Left empty, a local model follows the local context length under Limits.</p>
          <label>
            <input type="checkbox" name="optOut" />
            This cloud provider offers a training opt-out
          </label>
          <p>Confirm opt-outs under Limits. Other cloud policies stay unknown.</p>
          <p>Rate each capability from 1 to 5.</p>
          {DIMS.map((d) => (
            <label key={d}>
              {d}
              <input name={d} type="number" min="1" max="5" defaultValue="3" required />
            </label>
          ))}
        </details>
        {error && <p role="alert">{error}</p>}
        <button disabled={s.customModels.length >= MAX_CUSTOM_MODELS} className="primary">
          Add model
        </button>
      </form>
    </details>
  )
}

function StackPanel({ s, update, query, search }: ConfigProps & Pick<PanelProps, 'query' | 'search'>) {
  const [more, setMore] = useState(false)
  /** Owned when the panel opened, or unticked since: it stays in place. */
  const [seen, setSeen] = useState(s.accessIds)
  const found = PROVIDERS.map((p) => ({ ...p, accesses: p.accesses.filter(accessFilter(query)) })).filter((p) => p.accesses.length)
  const usual = (p: Provider) => !!query || p.accesses.some((a) => a.common)
  const rest = found.filter((p) => !usual(p))
  const providers = found.filter(usual)
  const others = rest.filter((p) => more || p.accesses.some((a) => s.accessIds.includes(a.id) || seen.includes(a.id)))
  const provider = (p: Provider) => {
    const selected = p.accesses.filter((a) => s.accessIds.includes(a.id))
    return (
      <details key={p.id + Boolean(query)} open={!!query}>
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
              onChange={() => {
                setSeen([...seen, a.id])
                toggleId({ s, update }, 'accessIds', a.id, a.label)
              }}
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
              {s.accessIds.includes(a.id) && a.notes?.map((note) => <small key={note}>{note}</small>)}
            </span>
          </label>
        ))}
      </details>
    )
  }
  return (
    <section>
      <p>Tick what you own. No API keys needed, and nothing here connects to your accounts.</p>
      <div className="search">
        <Search />
        <input
          type="search"
          placeholder="Find providers or models"
          aria-label="Search stack"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
      </div>
      {providers.length === 0 && <p>No matching access.</p>}
      {providers.map(provider)}
      {rest.length > 0 && (
        <button className="more" aria-expanded={more} onClick={() => setMore(!more)}>
          <ChevronDown />
          {more ? 'Fewer providers' : `More providers (${rest.length})`}
        </button>
      )}
      {others.map(provider)}
      {s.customModels.map((m) => (
        <button
          className="custom-model"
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
  )
}

function LimitsPanel({ s, update }: ConfigProps) {
  /** Selected accesses whose provider offers a training opt-out. */
  const optOuts = [
    ...ACCESSES.filter((a) => a.trainsOnData === 'opt-out' && s.accessIds.includes(a.id)),
    ...s.customModels.filter((m) => m.trainsOnData === 'opt-out').map((m) => ({ id: customKey(m.id), label: m.id, trainingNote: OPT_OUT })),
  ]
  const customLocal = s.customModels.filter((m) => m.kind === 'local')
  const hasLocal = customLocal.length > 0 || ACCESSES.some((a) => a.kind === 'local' && s.accessIds.includes(a.id))
  return (
    <section>
      <p>Sluice never uses a route that breaks a limit.</p>
      <label>
        Budget
        <select
          aria-describedby="budget-effect"
          value={s.budget}
          onChange={(e) => update({ budget: e.target.value as BudgetMode }, 'Budget updated')}
        >
          {Object.entries(BUDGET).map(([id, [label]]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <p id="budget-effect">{BUDGET[s.budget][1]}</p>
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
      {hasLocal && (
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
      )}
      {customLocal.map((m) => m.contextTokens && (
        <p key={m.id}>
          {m.id} keeps its own length, {m.contextTokens.toLocaleString('en-US')} tokens.
        </p>
      ))}
      {optOuts.length > 0 && (
        <div id="opt-outs" tabIndex={-1}>
          <h4>Sensitive data</h4>
          <p>
            Secrets and personal data only go to access that never trains on them. Turn training off in the
            provider's settings first, then confirm it here.
          </p>
          {optOuts.map((a) => (
            <Fragment key={a.id}>
              <label>
                <input
                  type="checkbox"
                  aria-describedby={a.trainingNote !== OPT_OUT ? `note-${a.id}` : undefined}
                  checked={s.trainingOptOutIds.includes(a.id)}
                  onChange={() => toggleId({ s, update }, 'trainingOptOutIds', a.id, 'opt-out confirmation')}
                />
                I opted out of training for {a.label}
              </label>
              {a.trainingNote !== OPT_OUT && <small id={`note-${a.id}`}>{a.trainingNote}</small>}
            </Fragment>
          ))}
        </div>
      )}
    </section>
  )
}
