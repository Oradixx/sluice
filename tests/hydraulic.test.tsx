// @vitest-environment jsdom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import App from '../src/App'
import { DEFAULT_SELECTION } from '../src/catalog'
import { modelLabel, optimize, routeLabel } from '../src/engine'
import { layoutGraph, workNode } from '../src/graph'
import { DYES } from '../src/hydraulic/dyes'
import {
  basinFamily,
  captionWidths,
  layoutTable,
  pourTable,
  reviewBasin,
  tableFamilies,
  TABLE_ORDER,
  viewId,
  WIDE,
  type Scene,
  type TableGeometry,
  type TableInput,
} from '../src/hydraulic/geometry'
import { createRelief } from '../src/hydraulic/relief'
import { gateState, takeover } from '../src/playback'
import { SAMPLE_TASKS, simulate } from '../src/simulator'
import { loadSelection, saveSelection } from '../src/state'
import type { AuthorRoleId, OrchestrationPlan, SimulationResult, UserSelection } from '../src/types'
import { EXAMPLES } from './helpers'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  localStorage.clear()
  history.replaceState(null, '', '/')
})

// Allow the orchestrator to switch providers when its model also runs complex work.
const failover = { ...DEFAULT_SELECTION, harness: 't3-code' as const }
function renderFailover() {
  saveSelection(failover)
  render(<App />)
}

/** One model in the whole stack, so no fallback of any kind. */
function renderSingleModel() {
  saveSelection({ ...DEFAULT_SELECTION, harness: 'opencode', accessIds: ['opencode-free'], requireIndependentReview: false })
  render(<App />)
}

function renderExample() {
  const view = render(<App />)
  fireEvent.click(screen.getByText('Schematic'))
  return view
}
const lamp = () => screen.getByRole('button', { name: 'UV light' })
const gate = (role: string) => screen.getByLabelText(`Close ${role} gate to simulate unavailability`)
const described = (el: Element) => el.getAttribute('aria-description')
const task = () => screen.getByLabelText('Task') as HTMLInputElement
const openPanel = (id: string) => fireEvent.click(document.getElementById('chip-' + id)!)
const trace = () => within(screen.getByLabelText('Simulation trace'))
const checked = (label: string) => (screen.getByLabelText(label) as HTMLInputElement).checked

describe('lighting', () => {
  test('the lamp persists across visits', () => {
    const view = render(<App />)
    expect(document.documentElement.dataset.light).toBe('day')
    fireEvent.click(lamp())
    expect(document.documentElement.dataset.light).toBe('uv')
    expect(localStorage.getItem('sluice:light')).toBe('uv')
    view.unmount()
    render(<App />)
    expect(lamp().getAttribute('aria-pressed')).toBe('true')
    expect(loadSelection()).toBeNull()
  })

  test('?light=uv wins until the user switches, and keeps other parameters', () => {
    history.replaceState(null, '', '/?light=uv&ref=team')
    render(<App />)
    expect(document.documentElement.dataset.light).toBe('uv')
    expect(localStorage.getItem('sluice:light')).toBeNull()
    fireEvent.click(lamp())
    expect(document.documentElement.dataset.light).toBe('day')
    expect(location.search).toBe('?ref=team')
  })

  test('blocked storage does not break the lamp', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    render(<App />)
    fireEvent.click(lamp())
    expect(document.documentElement.dataset.light).toBe('uv')
  })

  test('white text stays readable on every family fill', () => {
    const luminance = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => {
        const v = parseInt(hex.slice(i, i + 2), 16) / 255
        return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    for (const { fill } of Object.values(DYES)) expect(1.05 / (luminance(fill) + 0.05)).toBeGreaterThanOrEqual(4.5)
    expect(new Set(Object.values(DYES).map((d) => d.mark)).size).toBe(Object.keys(DYES).length)
  })
})

describe('sluice gates', () => {
  test('every author lane has a gate, direct work included', () => {
    renderExample()
    expect(document.querySelectorAll('.gate')).toHaveLength(8)
    expect(document.getElementById('junction:orchestrator')?.textContent).toContain('Direct work')
  })

  test('closing a gate runs a matching sample and shows the replacement', () => {
    renderExample()
    fireEvent.click(gate('Research'))
    expect(task().value).toBe(SAMPLE_TASKS.find((t) => t.id === 'summarize-document')!.text)
    expect(checked('Primary unavailable')).toBe(true)
    expect(gate('Research').getAttribute('aria-pressed')).toBe('true')
    const primary = within(document.getElementById('role:research')!)
    expect(primary.getByText('Unavailable')).toBeTruthy()
    expect(within(document.getElementById('fallback:research')!).getByText('Active fallback')).toBeTruthy()
    fireEvent.click(gate('Research'))
    expect(checked('Primary unavailable')).toBe(false)
    expect(document.querySelector('.node.active')).toBeNull()
  })

  test('only a gate launch previews the failed role and its actual backup on step one', () => {
    renderExample()
    fireEvent.click(gate('Complex coding'))
    const run = simulate(optimize(DEFAULT_SELECTION), task().value, { primaryUnavailable: true })
    expect(run.usedFallback).toBe(true)
    const moment = () => document.querySelector('.moment')!.textContent!
    expect(moment()).toContain('Complex coding · Primary unavailable')
    expect(moment()).toContain('Backup · ' + modelLabel(run.author!))
    expect(moment()).not.toContain('does the work')
    fireEvent.click(screen.getByText('Step'))
    expect(moment()).not.toContain('Complex coding · Primary unavailable')
    fireEvent.click(screen.getByText('Replay'))
    expect(checked('Primary unavailable')).toBe(true)
    expect(moment()).not.toContain('Complex coding · Primary unavailable')
  })

  test('the Complex coding gate closes and reopens although it shares its model with the orchestrator', () => {
    const plan = optimize(DEFAULT_SELECTION)
    const primary = (role: string) => plan.assignments.find((a) => a.role === role)!.primary.id
    expect(primary('complex')).toBe(primary('orchestrator'))
    renderExample()
    for (let turn = 0; turn < 2; turn++) {
      fireEvent.click(gate('Complex coding'))
      expect(checked('Primary unavailable')).toBe(true)
      expect(gate('Complex coding').getAttribute('aria-pressed')).toBe('true')
      expect(described(gate('Complex coding'))).toMatch(/^Reopen\. Claude Opus 5\.6 comes back/)
      fireEvent.click(gate('Complex coding'))
      expect(checked('Primary unavailable')).toBe(false)
      expect(gate('Complex coding').getAttribute('aria-pressed')).toBe('false')
    }
  })

  test('a quota outage does not pretend that a click reopens the gate', () => {
    renderFailover()
    fireEvent.click(screen.getByText('Simulate a task'))
    fireEvent.click(screen.getByLabelText('Quota exhausted'))
    fireEvent.click(screen.getByText('Simulate'))
    const stopped = screen.getByRole('button', { name: /^Close Complex coding gate .*already stopped: Quota empty/ })
    expect(stopped.getAttribute('aria-pressed')).toBe('false')
    expect(described(stopped)).toContain('also mark the primary unavailable')
  })

  test('a gate says who would take over, and shows the way around, before it shuts', () => {
    renderExample()
    const run = simulate(optimize(DEFAULT_SELECTION), SAMPLE_TASKS.find((t) => t.id === 'summarize-document')!.text, { primaryUnavailable: true })
    const result = `${modelLabel(run.author!)} takes over`
    expect(described(gate('Research'))).toBe('Close. ' + result)
    expect(document.querySelector('.gate-tag')).toBeNull()
    fireEvent.pointerEnter(gate('Research'))
    expect(document.querySelector('.gate-tag')!.textContent).toBe('Close · ' + result)
    expect([...document.querySelectorAll('path.detour')].map((p) => p.getAttribute('data-edge'))).toEqual(['fallback:research'])
    // Looking changes nothing.
    expect(screen.queryByLabelText('Task simulator')).toBeNull()
    fireEvent.pointerLeave(gate('Research'))
    expect(document.querySelector('.gate-tag, path.detour')).toBeNull()
  })

  test('a gate announces the cost of a paid orchestrator too', () => {
    // The backup is included in a plan, but only a paid route can lead while Claude Pro is out.
    const plan = optimize({ ...DEFAULT_SELECTION, harness: 'claude-code', accessIds: ['claude-pro', 'google-ai-pro', 'anthropic-api'] })
    const run = simulate(plan, SAMPLE_TASKS.find((t) => t.id === 'storage-decision')!.text, { primaryUnavailable: true })
    expect(run.steps.filter((s) => s.askFirst).map((s) => s.kind)).toEqual(['classify'])
    expect(takeover(run)).toBe(`${modelLabel(run.author!)} takes over once you approve the cost`)
  })

  test('a gate without a backup says so', () => {
    renderSingleModel()
    expect(described(gate('Writing'))).toBe('Close. Nobody can take over')
  })

  test.each([
    ['quotaExhausted', 'pool', 'Quota empty'],
    ['primaryUnavailable', 'id', 'Unavailable'],
  ] as const)('an outage (%s) shuts every gate that shares the same %s', (scenario, key, reason) => {
    const plan = optimize(DEFAULT_SELECTION)
    const run = simulate(plan, SAMPLE_TASKS[0].text, { [scenario]: true })
    const down = plan.assignments.find((a) => a.role === 'complex')!.primary
    const hit = plan.assignments.filter((a) => a.primary[key] === down[key]).map((a) => a.role)
    expect(hit.length).toBeGreaterThan(1)
    for (const { role } of plan.assignments) {
      const state = gateState(role, plan, run)
      expect(state.reason, role).toBe(hit.includes(role) ? reason : undefined)
      if (role !== 'complex') expect(state.kind, role).toBe(hit.includes(role) ? 'linked' : 'open')
      expect(gateState(role, plan).kind).toBe('open')
    }
  })

  test('no view, panel or simulation step makes React complain', () => {
    const error = vi.spyOn(console, 'error')
    const warn = vi.spyOn(console, 'warn')
    renderFailover()
    for (const id of ['preset', 'goal', 'harness', 'stack', 'limits']) openPanel(id)
    for (const role of ['Complex coding', 'Direct work']) {
      fireEvent.click(gate(role))
      for (let i = 0; i < 4; i++) fireEvent.click(screen.getByText('Step'))
      fireEvent.click(document.getElementById('role:complex')!)
      fireEvent.click(document.querySelector('.node.reviewer')!)
    }
    fireEvent.click(gate('Complex coding'))
    fireEvent.click(screen.getByText('Step'))
    expect(document.getElementById('fallback:complex')?.textContent).toContain('GPT-6.3 Astra')
    fireEvent.click(screen.getByText('Reviews'))
    fireEvent.click(lamp())
    fireEvent.click(screen.getByText('Export'))
    fireEvent.click(screen.getByText('Start'))
    expect(document.querySelector('.relief')?.getAttribute('data-renderer')).toBe('svg')
    // A single model has nobody to take over Direct work.
    cleanup()
    renderSingleModel()
    fireEvent.click(gate('Direct work'))
    expect(trace().getByText(/No orchestrator is available/)).toBeTruthy()
    fireEvent.click(document.getElementById('orchestrator')!)
    expect([...error.mock.calls, ...warn.mock.calls]).toEqual([])
  })

  test('the trace flows only while it plays', () => {
    renderFailover()
    fireEvent.click(gate('Complex coding'))
    fireEvent.click(screen.getByText('Step'))
    expect(document.querySelector('path.trace')).toBeTruthy()
    expect(document.querySelector('path.flowing')).toBeNull()
    fireEvent.click(screen.getByText('Play'))
    expect(document.querySelector('path.flowing')).toBeTruthy()
    fireEvent.click(screen.getByText('Export'))
    expect(document.querySelector('path.flowing')).toBeNull()
  })

  test('a gate keeps the custom task and the other scenario flags', () => {
    renderExample()
    fireEvent.click(screen.getByText('Simulate a task'))
    fireEvent.change(task(), { target: { value: 'Implement a new API endpoint for refunds' } })
    fireEvent.click(screen.getByLabelText('Quota exhausted'))
    fireEvent.click(screen.getByLabelText('Sensitive input'))
    fireEvent.click(gate('Writing'))
    expect(task().value).toBe('Implement a new API endpoint for refunds')
    expect(['Primary unavailable', 'Quota exhausted', 'Sensitive input'].map(checked)).toEqual([true, true, true])
    expect((screen.getByLabelText('Type of work') as HTMLSelectElement).value).toBe('writing')
    expect(gate('Writing').getAttribute('aria-pressed')).toBe('true')
  })

  test('the direct work gate shuts and reopens even when nobody can take over', () => {
    renderSingleModel()
    fireEvent.click(gate('Direct work'))
    expect(trace().getByText(/No orchestrator is available/)).toBeTruthy()
    expect(document.querySelector('.moment')?.textContent).toContain('Direct work · Primary unavailable')
    expect(document.querySelector('.moment')?.textContent).not.toContain('Backup ·')
    expect(gate('Direct work').getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(gate('Direct work'))
    expect(checked('Primary unavailable')).toBe(false)
  })

  test('an uncovered role has a shut gate and a dry canal', () => {
    saveSelection({ ...DEFAULT_SELECTION, accessIds: [] })
    render(<App />)
    expect((gate('Research') as HTMLButtonElement).disabled).toBe(true)
    expect(document.getElementById('role:research')?.textContent).toContain('No route')
    expect(screen.getByRole('button', { name: '0 families to review' }).textContent).toMatch(/^0/)
  })
})

describe('simulation state', () => {
  test('editing the task or the plan retires the run and its position together', () => {
    renderExample()
    fireEvent.click(gate('Complex coding'))
    for (let i = 0; i < 4; i++) fireEvent.click(screen.getByText('Step'))
    fireEvent.change(task(), { target: { value: 'hello' } })
    expect(screen.queryByText('Step')).toBeNull()
    fireEvent.click(screen.getByText('Simulate'))
    expect(screen.getByText(/^1 of/)).toBeTruthy()
    openPanel('limits')
    fireEvent.change(screen.getByLabelText('Budget'), { target: { value: 'performance' } })
    expect(screen.queryByText('Step')).toBeNull()
    expect(document.querySelector('.node.active')).toBeNull()
  })

  test('the inspector separates the planned primary from the active fallback', () => {
    renderFailover()
    fireEvent.click(gate('Complex coding'))
    fireEvent.click(document.getElementById('role:complex')!)
    const plan = optimize(failover)
    const run = simulate(plan, SAMPLE_TASKS[0].text, { primaryUnavailable: true })
    const current = screen.getByLabelText('Current simulation')
    const terms = [...current.querySelectorAll('dt')].map((dt) => [dt.textContent, dt.nextElementSibling?.textContent])
    expect(terms.map(([label]) => label)).toEqual(['Planned primary', 'Active author', 'Reviewing model'])
    expect(terms[0][1]).toContain('Unavailable')
    expect(terms[1][1]).toContain(run.steps.find((s) => s.kind === 'reroute')!.detail)
    expect(run.author!.id).not.toBe(plan.assignments.find((a) => a.role === 'complex')!.primary.id)
    fireEvent.click(document.getElementById('role:writing')!)
    expect(screen.queryByLabelText('Current simulation')).toBeNull()
  })

  test('the gate preview flags payment approval for a paid backup', () => {
    saveSelection({
      ...failover,
      accessIds: ['claude-max', 'anthropic-api'],
      allowPaidFallback: true,
    })
    render(<App />)
    fireEvent.click(screen.getByText('Simulate a task'))
    fireEvent.click(screen.getByLabelText('Quota exhausted'))
    fireEvent.click(gate('Complex coding'))
    expect(document.querySelector('.moment')?.textContent).toContain('Backup asks before paying')
  })

  test('a paid replacement asks for approval in the inspector', () => {
    saveSelection({
      ...DEFAULT_SELECTION,
      harness: 't3-code',
      accessIds: ['claude-max', 'anthropic-api'],
      requireIndependentReview: false,
      allowPaidFallback: true,
    })
    render(<App />)
    fireEvent.click(screen.getByText('Simulate a task'))
    fireEvent.click(screen.getByLabelText('Quota exhausted'))
    fireEvent.click(screen.getByText('Simulate'))
    fireEvent.click(document.getElementById('role:complex')!)
    expect(within(screen.getByLabelText('Current simulation')).getAllByText('Payment approval required').length).toBeGreaterThan(0)
    fireEvent.click(document.getElementById('orchestrator')!)
    const orchestration = screen.getByLabelText('Orchestration in this simulation')
    const terms = [...orchestration.querySelectorAll('dt')].map((dt) => [dt.textContent, dt.nextElementSibling?.textContent])
    expect(terms.map(([label]) => label)).toEqual(['Planned orchestrator', 'Running orchestrator'])
    expect(terms[1][1]).not.toContain(terms[0][1])
    expect(terms[1][1]).toContain('Payment approval required')
  })

  test('the inspector shows why orchestration is blocked', () => {
    renderSingleModel()
    fireEvent.click(gate('Direct work'))
    fireEvent.click(document.getElementById('orchestrator')!)
    const orchestration = screen.getByLabelText('Orchestration in this simulation')
    expect(orchestration.textContent).toContain('Nobody: the task is blocked')
    expect(orchestration.textContent).toContain('No orchestrator is available')
  })

  test('a fallback separates the active review from the planned one', () => {
    renderFailover()
    fireEvent.click(gate('Complex coding'))
    fireEvent.click(document.getElementById('role:complex')!)
    const plan = optimize(failover)
    const run = simulate(plan, SAMPLE_TASKS[0].text, { primaryUnavailable: true })
    const primary = plan.assignments.find((a) => a.role === 'complex')!.primary
    const planned = plan.review.find((r) => r.authorFamily === primary.family)!.reviewers[0]
    expect(routeLabel(run.author!)).toContain('GPT-6.3 Astra')
    expect(screen.getByLabelText('Current simulation').textContent).toContain(routeLabel(run.author!))
    expect(run.reviewer!.id).not.toBe(planned.id)
    const active = screen.getByText('Active review')
    expect(active.nextElementSibling?.textContent).toContain(routeLabel(run.reviewer!))
    expect(screen.getByText(/^Planned review for the primary/).nextElementSibling?.textContent).toContain(routeLabel(planned))
    fireEvent.click(document.getElementById('role:writing')!)
    expect(screen.queryByText('Active review')).toBeNull()
  })
})

describe('review basins', () => {
  function reviews(patch: Partial<UserSelection> = {}) {
    saveSelection({ ...DEFAULT_SELECTION, ...patch })
    render(<App />)
    fireEvent.click(screen.getByText('Reviews'))
    return screen.getByLabelText('Review Matrix')
  }

  test.each([390, 1440])('opens the selected reviewer and restores focus to that basin at %i px', (width) => {
    vi.stubGlobal('innerWidth', width)
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(width)
    const matrix = reviews()
    expect(within(matrix).getAllByText('All reviews are independent.')).toHaveLength(1)
    expect(matrix.querySelector('.relief[data-renderer="svg"] .relief-bed path')).toBeTruthy()
    const first = optimize(DEFAULT_SELECTION).review[0]!
    const row = matrix.querySelector('article')!
    const buttons = within(row).getAllByRole('button')
    expect(buttons).toHaveLength(3)
    expect(buttons[1].textContent).toContain('Preferred reviewer')
    expect(buttons[2].textContent).toContain('Next in line')
    for (const [i, button] of buttons.entries()) {
      fireEvent.click(button)
      const inspector = screen.getByLabelText('Route inspector')
      expect(inspector.querySelector('.headline')?.textContent).toBe(modelLabel(first.reviewers[i === 2 ? 1 : 0]))
      expect(document.activeElement).toBe(within(inspector).getByLabelText('Close inspector'))
      fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
      expect(document.activeElement).toBe(button)
    }
  })

  test('a family that only writes as a backup still has a reviewer', () => {
    const matrix = reviews({ accessIds: ['claude-max', 'local-qwen3.8'] })
    expect(within(matrix).getByText(/much weaker/)).toBeTruthy()
    const writer = matrix.querySelector('article[aria-label="Qwen work"] .writer')!
    expect(writer.textContent).toMatch(/writesBackup only.*Research/)
    expect(writer.closest('article')!.querySelector('.preferred')).toBeTruthy()
  })

  test('same-model review needs a fresh context and an optional independence rule', () => {
    const matrix = reviews({ accessIds: ['local-qwen4'], requireIndependentReview: false })
    expect(within(matrix).getByText(/same model reviews its own work.*fresh context/)).toBeTruthy()
    expect(within(matrix).getByRole('button', { name: /Same-family reviewer/ })).toBeTruthy()
    expect(matrix.querySelector('.preferred .ring')?.getAttribute('data-family')).toBe('qwen')
    expect(matrix.querySelector('.alternate')).toBeNull()
  })

  test.each([true, false])('an independent review blocked by limits keeps the policy visible (required %s)', (required) => {
    const matrix = reviews({ accessIds: ['local-qwen4', 'openai-api'], budget: 'free-only', requireIndependentReview: required })
    expect(within(matrix).getByText(/Independent review blocked/)).toBeTruthy()
    expect(!!within(matrix).queryByText(/Ineligible/)).toBe(required)
    expect(matrix.querySelector('.preferred .ring')?.hasAttribute('data-family')).toBe(!required)
    expect(within(matrix).queryByRole('button', { name: /Preferred reviewer|Next in line/ })).toBeNull()
    const reviewer = within(matrix).getByRole('button', { name: required ? /Ineligible: same family/ : /Same-family reviewer/ })
    fireEvent.click(reviewer)
    const inspector = screen.getByLabelText('Route inspector')
    expect(inspector.textContent).not.toMatch(/Preferred reviewer|Next in line/)
    expect(inspector.textContent).toContain(required ? 'Ineligible: same family' : 'Same-family reviewer')
  })

  test('same-family candidates cannot run when independence is required', () => {
    const matrix = reviews({ accessIds: ['claude-max'], requireIndependentReview: true })
    expect(within(matrix).getAllByText(/Ineligible/)).toHaveLength(2)
    expect(matrix.querySelectorAll('.reviewers [data-family]')).toHaveLength(0)
    expect(matrix.textContent).not.toMatch(/Preferred reviewer|Next in line|reviews its own work|fresh context/)
    fireEvent.click(within(matrix).getAllByRole('button', { name: /Ineligible: same family/ })[1])
    const inspector = screen.getByLabelText('Route inspector')
    expect(inspector.textContent).not.toMatch(/Preferred reviewer|Next in line|fresh context/)
    expect(inspector.textContent).toContain('Have a person review this work')
  })

  test.each([
    ['balanced', false, true],
    ['performance', false, true],
    ['performance', true, false],
  ] as const)('the planned paid reviewer discloses approval for %s with paid fallback %s', (budget, allowPaidFallback, approval) => {
    const matrix = reviews({ accessIds: ['claude-pro', 'chatgpt-plus', 'openai-api'], budget, allowPaidFallback })
    fireEvent.click(within(matrix).getByRole('button', { name: /Next in line.*OpenAI API/ }))
    const inspector = screen.getByLabelText('Route inspector')
    expect(inspector.querySelector('.inspector-head')?.textContent).toContain('OpenAI API')
    expect(!!within(inspector).queryByText('Payment approval required to switch')).toBe(approval)
  })

  test('a dry basin opens even when there are no candidates', () => {
    const matrix = reviews({ harness: 'opencode', accessIds: ['local-qwen4'], localContextTokens: 32768 })
    fireEvent.click(within(matrix).getByRole('button', { name: /No reviewer/ }))
    expect(screen.getByLabelText('Route inspector').textContent).toContain('Nothing in your stack can review this work.')
    expect(screen.getByLabelText('Route inspector').textContent).not.toContain('fresh context')
  })

  test('no families means no basins', () => {
    const matrix = reviews({ accessIds: [] })
    expect(matrix.textContent).toContain('No assigned families to review.')
    expect(matrix.querySelector('article,.relief')).toBeNull()
  })
})

describe('views and remedies', () => {
  test('the review matrix lists every entry of the plan', () => {
    renderExample()
    fireEvent.click(screen.getByRole('button', { name: /families reviewed/ }))
    const matrix = screen.getByLabelText('Review Matrix')
    expect(matrix.querySelectorAll('article')).toHaveLength(optimize(DEFAULT_SELECTION).review.length)
    expect(screen.getByText('Reviews').getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(screen.getByText('Routes'))
    expect(screen.queryByLabelText('Review Matrix')).toBeNull()
    expect(document.querySelectorAll('.node.specialist')).toHaveLength(7)
    expect(document.querySelectorAll('path.delegation')).toHaveLength(8)
  })

  test('a draft opens its gate once the blocking stack is fixed', () => {
    saveSelection({ ...DEFAULT_SELECTION, accessIds: ['claude-pro'] })
    render(<App />)
    fireEvent.click(screen.getByText('Export'))
    expect(screen.getByRole('img', { name: /Export gate closed/ })).toBeTruthy()
    fireEvent.click(screen.getAllByRole('button', { name: 'Open Stack' })[0])
    fireEvent.change(screen.getByLabelText('Search stack'), { target: { value: 'ChatGPT Plus' } })
    fireEvent.click(screen.getByLabelText(/^ChatGPT Plus/))
    fireEvent.click(screen.getByText('Export'))
    expect(screen.getByRole('img', { name: /Export gate open/ })).toBeTruthy()
  })

  test('the automatic gauge counts assigned routes only', () => {
    saveSelection({ ...DEFAULT_SELECTION, accessIds: [] })
    render(<App />)
    expect(screen.getByRole('button', { name: /No assigned routes/ }).textContent).toMatch(/^0\/0/)
  })

  test('the matrix drops the controls that only act on the map', () => {
    renderExample()
    expect(screen.getByRole('switch', { name: 'Backups' })).toBeTruthy()
    expect(screen.getByText(/Select a basin to inspect/)).toBeTruthy()
    fireEvent.click(screen.getByText('Reviews'))
    expect(screen.queryByRole('switch', { name: 'Backups' })).toBeNull()
    expect(screen.queryByText(/Select a basin to inspect/)).toBeNull()
  })

  test('the access filter narrows Start without losing selections', () => {
    render(<App />)
    fireEvent.click(screen.getByRole('checkbox', { name: 'Claude Pro' }))
    fireEvent.change(screen.getByRole('searchbox', { name: 'Filter access' }), { target: { value: 'local' } })
    expect(screen.getByRole('group', { name: 'Local models' })).toBeTruthy()
    expect(screen.queryByRole('checkbox', { name: 'Claude Pro' })).toBeNull()
    expect(screen.getByText('8/8 roles covered')).toBeTruthy()
    expect(document.querySelector<HTMLElement>('.wordmark')?.dataset.families).toBe('anthropic')
  })
})

describe('table geometry', () => {
  type Options = Partial<Pick<TableInput, 'width' | 'height' | 'effortOf'>> & { run?: SimulationResult; tall?: number; show?: boolean }
  /** Lays a plan out as the app does, with every caption `tall` pixels high unless it is Direct work. */
  function lay(plan: OrchestrationPlan, { run, tall = 100, show = true, ...rest }: Options = {}) {
    const families = tableFamilies(plan, run)
    const assigned = (role: AuthorRoleId) => plan.assignments.find((a) => a.role === role)
    const heights = Object.fromEntries(['orchestrator', ...TABLE_ORDER.map(workNode), ...families.map(reviewBasin)].map((id) => [id, tall]))
    heights[workNode('orchestrator')] = run?.classification.role === 'orchestrator' ? tall : 18
    const map = layoutTable({
      width: 1440,
      height: 760,
      families,
      authorOf: (role) => assigned(role)?.primary.family,
      effortOf: (role) => assigned(role)?.effort,
      backup: (role) => (show && !!assigned(role)?.fallbacks.length) || (!!run?.usedFallback && role === run.classification.role),
      heights,
      trace: run && { role: run.classification.role, family: run.author?.family, fallback: run.usedFallback },
      ...rest,
    })
    return { map, heights }
  }
  /** Captions that touch a canal, a basin, another caption or the edge of the table. */
  function collisions({ map, heights }: { map: TableGeometry; heights: Record<string, number> }) {
    const heightOf = (id: string) => heights[id] ?? heights[reviewBasin(basinFamily(id)!)]
    const boxes = Object.entries(map.captions).map(([id, c]) => ({ id, left: c.x, top: c.y, right: c.x + c.width, bottom: c.y + heightOf(id) }))
    const found = new Set<string>()
    for (const box of boxes) {
      const near = (x: number, y: number, r: number) => x > box.left - r && x < box.right + r && y > box.top - r && y < box.bottom + r
      if (box.left < 0 || box.right > map.width || box.top < 0 || box.bottom > map.height) found.add(`${box.id} × edge`)
      for (const other of boxes) {
        if (other.id !== box.id && box.left < other.right && other.left < box.right && box.top < other.bottom && other.top < box.bottom) found.add(`${box.id} × ${other.id}`)
      }
      for (const shape of map.shapes) {
        const points = shape.kind === 'canal' ? shape.pts : [[shape.x0, shape.y], [shape.x1, shape.y]]
        points.slice(1).forEach(([x, y], i) => {
          const [fromX, fromY] = points[i]
          const steps = Math.ceil(Math.hypot(x - fromX, y - fromY) / 3)
          for (let n = 0; n <= steps; n++) {
            const t = steps && n / steps
            if (near(fromX + (x - fromX) * t, fromY + (y - fromY) * t, shape.r)) found.add(`${box.id} × ${shape.kind}:${shape.id}`)
          }
        })
      }
    }
    return [...found]
  }
  const direct = SAMPLE_TASKS.find((t) => t.id === 'vague-request')!.text
  const WIDTHS = [1440, 1280, 1048, 1024, WIDE, 834, 390, 360]

  test('roles keep their place whatever the plan assigns', () => {
    const plan = optimize(DEFAULT_SELECTION)
    for (const width of [1440, 390]) {
      const a = lay(plan, { width, effortOf: () => 'low' }).map
      const b = lay(plan, { width, effortOf: () => 'max' }).map
      expect(b.captions).toEqual(a.captions)
      expect(b.gates).toEqual(a.gates)
    }
  })

  test('every example lays the specialists out in the same order and at the same place', () => {
    expect(TABLE_ORDER).toEqual(['design', 'coding', 'complex', 'architecture', 'writing', 'research', 'mechanical'])
    const places = EXAMPLES.map(({ selection }) => {
      const { map } = lay(optimize({ ...DEFAULT_SELECTION, ...selection }))
      return TABLE_ORDER.map((role) => map.gates[role].x)
    })
    for (const xs of places) {
      expect(xs).toEqual(places[0])
      expect(xs).toEqual([...xs].sort((a, b) => a - b))
    }
    for (const { selection } of EXAMPLES) {
      const { map } = lay(optimize({ ...DEFAULT_SELECTION, ...selection }), { width: 390 })
      const ys = TABLE_ORDER.map((role) => map.gates[role].y)
      expect(ys).toEqual([...ys].sort((a, b) => a - b))
    }
  })

  test('every canonical node and edge has a place, and a run drains the other lanes', () => {
    const plan = optimize(failover)
    const run = simulate(plan, SAMPLE_TASKS[0].text, { primaryUnavailable: true })
    for (const width of [1440, 390]) {
      const { map } = lay(plan, { width, run })
      const graph = layoutGraph(plan, run)
      for (const n of graph.nodes) expect(map.basins[viewId(n.id, map)], n.id).toBeTruthy()
      for (const e of graph.edges) {
        // Alternative reviews are only carved for the task that takes them.
        const onDemand = e.id === 'review:orchestrator' || (e.kind === 'fallback-review' && e.role !== 'complex')
        if (onDemand) expect(map.edges[e.id], e.id).toBeUndefined()
        else expect(map.edges[e.id]?.length, e.id).toBeGreaterThan(1)
      }
      expect(Object.keys(map.gates)).toHaveLength(TABLE_ORDER.length + 1)
      const wet = pourTable(map, plan, run, run.steps.length - 1).map((i) => i.id)
      expect(wet).toContain('fallback:complex')
      expect(wet).toContain('fallback-review:complex')
      expect(basinFamily(map.reviews.complex!)).toBe(run.author!.family)
      expect(wet).toContain(map.reviews.complex)
      expect(wet).not.toContain('role:complex')
      expect(wet.some((id) => id.endsWith(':research'))).toBe(false)
    }
  })

  test('held water stops against the plate, downstream of the way around', () => {
    for (const width of WIDTHS) {
      const { map } = lay(optimize(failover), { width })
      for (const role of ['orchestrator', ...TABLE_ORDER] as AuthorRoleId[]) {
        const { x, y, r, side } = map.gates[role]
        const [endX, endY] = map.upstream[role].at(-1)!
        // The poured dye ends in a round cap, a little wider than the canal.
        const gap = (side === 'right' ? y - endY : Math.abs(x - endX)) - (r + 2.5)
        expect(gap, `${role} ${width}`).toBeGreaterThan(-3)
        expect(gap, `${role} ${width}`).toBeLessThan(3)
        expect(map.shapes.some((s) => s.id === 'slot:' + role)).toBe(true)
      }
    }
  })

  test('captions keep clear of the water at every width and measured height', () => {
    for (const { id, selection } of EXAMPLES) {
      const plan = optimize({ ...DEFAULT_SELECTION, ...selection })
      for (const width of WIDTHS) {
        for (const tall of [60, 100, 190]) expect(collisions(lay(plan, { width, tall })), `${id} ${width} ${tall}`).toEqual([])
      }
    }
  })

  test('taller captions push the next tier down instead of meeting it', () => {
    const plan = optimize(DEFAULT_SELECTION)
    for (const width of [1440, 390]) {
      const [short, long] = [60, 240].map((tall) => lay(plan, { width, height: 0, tall }).map)
      expect(long.height).toBeGreaterThan(short.height)
      expect(long.gates.coding.y - long.gates.design.y).toBeGreaterThan(short.gates.coding.y - short.gates.design.y)
    }
    expect(captionWidths(1440, 3).role).toBeLessThan(captionWidths(1440, 3).lane!)
  })

  test('direct work is a spillway beside the orchestrator, and its review clears every caption', () => {
    const plan = optimize(failover)
    const { map } = lay(plan)
    const [spill, source] = [map.basins[workNode('orchestrator')], map.basins.orchestrator]
    expect(spill.y).toBe(source.y)
    expect(spill.x1).toBeLessThan(map.gates.orchestrator.x)
    expect(map.gates.orchestrator.x).toBeLessThan(source.x0)
    expect(map.edges['review:orchestrator']).toBeUndefined()
    for (const [scenario, edge] of [
      [{ reviewRequested: true }, 'review:orchestrator'],
      [{ primaryUnavailable: true, reviewRequested: true }, 'fallback-review:orchestrator'],
    ] as const) {
      const run = simulate(plan, direct, scenario)
      expect(run.classification.role).toBe('orchestrator')
      expect(run.usedFallback).toBe(edge === 'fallback-review:orchestrator')
      for (const width of WIDTHS) {
        // The label grows with "Unavailable", "Active fallback" and "Asks first".
        for (const tall of [18, 56, 72, 90]) {
          const table = lay(plan, { width, tall, run })
          expect(table.map.edges[edge]?.length, `${edge} ${width}`).toBeGreaterThan(1)
          expect(collisions(table).filter((c) => c.includes('orchestrator')), `${edge} ${width} ${tall}`).toEqual([])
        }
      }
    }
  })
})

describe('renderers', () => {
  const scene: Scene = {
    width: 60,
    height: 40,
    k: 1,
    shapes: [{ kind: 'canal', id: 'a', pts: [[0, 20], [60, 20]], r: 5 }],
    inks: [{ kind: 'canal', id: 'a', pts: [[0, 20], [60, 20]], r: 5, stops: [[0, '#F0287D'], [1, '#2463F2']] }],
  }
  function fakeCanvas(reduced: boolean) {
    const context = new Proxy({}, { get: (_, key) => (key === 'createLinearGradient' ? () => ({ addColorStop() {} }) : () => {}), set: () => true })
    vi.stubGlobal('CanvasRenderingContext2D', class {})
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((type: string) => (type === '2d' ? context : null)) as never)
    vi.stubGlobal('matchMedia', () => ({ matches: reduced, addEventListener() {}, removeEventListener() {} }))
    let now = 0
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    const queue: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => queue.push(f))
    vi.stubGlobal('cancelAnimationFrame', () => {})
    /** Runs frames until the renderer sleeps, or gives up at the limit. */
    return (limit: number) => {
      let frames = 0
      while (frames < limit && queue.length) {
        now += 16
        frames++
        queue.shift()!(now)
      }
      return frames
    }
  }

  test('without a canvas, the SVG layer carries the whole diagram', () => {
    renderExample()
    const relief = document.querySelector<HTMLElement>('.table .relief')!
    expect(relief.dataset.renderer).toBe('svg')
    expect(relief.getAttribute('aria-hidden')).toBe('true')
    expect(relief.querySelectorAll('.relief-bed path').length).toBeGreaterThan(24)
    expect(document.querySelectorAll('path.delegation')).toHaveLength(8)
    expect(document.querySelectorAll('path.review')).toHaveLength(7)
  })

  test('without WebGL2, Canvas2D draws, settles, then sleeps', () => {
    const run = fakeCanvas(false)
    const renderer = vi.fn()
    const relief = createRelief(document.body, renderer)
    expect(renderer).toHaveBeenLastCalledWith('canvas2d')
    relief.set(scene, { live: false, uv: false, paused: false })
    const frames = run(2000)
    expect(frames).toBeGreaterThan(60)
    expect(frames).toBeLessThan(600)
    relief.set({ ...scene }, { live: true, uv: false, paused: false })
    expect(run(1000)).toBe(1000)
    relief.destroy()
    expect(document.querySelector('canvas')).toBeNull()
  })

  test('a drifting current rests when nobody moves, and starts again with the pointer', () => {
    const run = fakeCanvas(false)
    const relief = createRelief(document.body, () => {})
    relief.set(scene, { live: false, uv: false, paused: false, drift: true })
    const frames = run(3000)
    expect(frames).toBeGreaterThan(1000)
    expect(frames).toBeLessThan(2000)
    fireEvent.pointerMove(window)
    expect(run(200)).toBe(200)
    relief.destroy()
  })

  /** A WebGL2 context that records what it allocates and frees. */
  function fakeGpu() {
    const gpu = { live: new Set<object>(), links: true, lost: 0 }
    vi.stubGlobal('WebGL2RenderingContext', class {})
    const context = new Proxy(
      {},
      {
        get: (_, key: string) => {
          if (key.startsWith('create')) return () => {
            const handle = {}
            gpu.live.add(handle)
            return handle
          }
          if (key.startsWith('delete')) return (handle: object) => gpu.live.delete(handle)
          if (key === 'getProgramParameter') return () => gpu.links
          // No WEBGL_lose_context: cleanup must not depend on it.
          if (key === 'getExtension') return () => null
          return () => {}
        },
      },
    )
    const fallback = vi.mocked(HTMLCanvasElement.prototype.getContext).getMockImplementation()!
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockImplementation(function (this: HTMLCanvasElement, type: string) {
      return type === 'webgl2' ? context : (fallback as (t: string) => unknown).call(this, type)
    } as never)
    return gpu
  }

  test('a lost WebGL context hands over to Canvas2D and comes back', () => {
    const run = fakeCanvas(false)
    const gpu = fakeGpu()
    const renderer = vi.fn()
    const host = document.createElement('div')
    const relief = createRelief(host, renderer)
    relief.set(scene, { live: false, uv: false, paused: false })
    const built = gpu.live.size
    const canvas = host.querySelector('canvas')!
    expect(renderer).toHaveBeenLastCalledWith('webgl2')
    const lost = new Event('webglcontextlost', { cancelable: true })
    canvas.dispatchEvent(lost)
    expect(lost.defaultPrevented).toBe(true)
    expect(renderer).toHaveBeenLastCalledWith('canvas2d')
    expect(host.querySelector('canvas')).not.toBe(canvas)
    expect(run(2000)).toBeGreaterThan(0)
    gpu.live.clear()
    canvas.dispatchEvent(new Event('webglcontextrestored'))
    expect(renderer).toHaveBeenLastCalledWith('webgl2')
    expect(host.querySelector('canvas')).toBe(canvas)
    expect(gpu.live.size).toBe(built)
    relief.destroy()
    expect(gpu.live.size).toBe(0)
    expect(host.querySelector('canvas')).toBeNull()
  })

  test('a failed setup or restoration stays on Canvas2D and leaks nothing', () => {
    fakeCanvas(false)
    const gpu = fakeGpu()
    gpu.links = false
    const renderer = vi.fn()
    createRelief(document.createElement('div'), renderer).destroy()
    expect(renderer).toHaveBeenLastCalledWith('canvas2d')
    expect(gpu.live.size).toBe(0)

    gpu.links = true
    const host = document.createElement('div')
    const relief = createRelief(host, renderer)
    relief.set(scene, { live: false, uv: false, paused: false })
    const canvas = host.querySelector('canvas')!
    canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }))
    gpu.live.clear()
    gpu.links = false
    canvas.dispatchEvent(new Event('webglcontextrestored'))
    expect(renderer).toHaveBeenLastCalledWith('canvas2d')
    expect(gpu.live.size).toBe(0)
    relief.destroy()
  })

  test('reduced motion applies as soon as the preference changes', () => {
    const run = fakeCanvas(false)
    let changed = () => {}
    const query = { matches: false, addEventListener: (_: string, f: () => void) => (changed = f), removeEventListener() {} }
    vi.stubGlobal('matchMedia', () => query)
    const relief = createRelief(document.createElement('div'), () => {})
    relief.set(scene, { live: true, uv: false, paused: false })
    expect(run(50)).toBe(50)
    relief.set(scene, { live: true, uv: false, paused: true })
    run(10)
    query.matches = true
    changed()
    relief.set(scene, { live: true, uv: false, paused: false })
    expect(run(100)).toBe(1)
    relief.destroy()
  })

  test('unmounting cancels the frame in flight', () => {
    const run = fakeCanvas(false)
    const cancel = vi.fn()
    vi.stubGlobal('cancelAnimationFrame', cancel)
    const host = document.createElement('div')
    const relief = createRelief(host, () => {})
    relief.set(scene, { live: true, uv: false, paused: false })
    relief.destroy()
    expect(cancel).toHaveBeenCalled()
    // Even a frame that still fires draws nothing and schedules no other.
    expect(run(100)).toBe(1)
    expect(host.childElementCount).toBe(0)
  })

  test('a view that was never shown creates no renderer', () => {
    fakeCanvas(false)
    render(<App />)
    expect(document.querySelector('.work .relief canvas')).toBeNull()
    fireEvent.click(screen.getByText('Schematic'))
    expect(document.querySelector('.work .relief canvas')).toBeTruthy()
  })

  test('reduced motion draws one still frame, even during a simulation', () => {
    const run = fakeCanvas(true)
    const relief = createRelief(document.body, () => {})
    relief.set(scene, { live: true, uv: true, paused: false })
    expect(run(100)).toBe(1)
    relief.destroy()
  })
})
