// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import App from '../src/App'
import { modelLabel, optimize } from '../src/engine'
import { encodeSelection, saveSelection, loadSelection } from '../src/state'
import { ACCESSES, DEFAULT_SELECTION, PROVIDERS } from '../src/catalog'
import type { UserSelection } from '../src/types'
import { EXAMPLES, flatRatings } from './helpers'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  localStorage.clear()
  history.replaceState(null, '', '/')
})

function renderExample() {
  const view = render(<App />)
  fireEvent.click(screen.getByText('Schematic'))
  return view
}
/** Opens a settings panel from its chip. */
function openPanel(id: 'preset' | 'goal' | 'harness' | 'stack' | 'limits') {
  const chip = document.getElementById('chip-' + id)!
  if (chip.getAttribute('aria-expanded') === 'false') fireEvent.click(chip)
}
const backups = () => screen.getByRole('switch', { name: 'Backups' })

test('first visit builds one undoable setup from the goal, harness and filtered access', () => {
  const view = render(<App />)
  expect(screen.getByRole('button', { name: 'Start', pressed: true })).toBeTruthy()
  const start = within(screen.getByRole('main'))
  const build = start.getByRole('button', { name: 'Build orchestration' }) as HTMLButtonElement
  expect(build.disabled).toBe(true)
  const goals = within(start.getByRole('radiogroup', { name: 'What matters most?' }))
  expect(goals.getAllByRole('radio')).toHaveLength(4)
  expect(goals.getByRole('radio', { name: 'Writing & Content', description: /Clear prose/ })).toBeTruthy()
  fireEvent.click(goals.getByRole('radio', { name: /^Coding/ }))
  const harnesses = within(start.getByRole('radiogroup', { name: 'Where will it run?' }))
  expect(harnesses.getByRole('radio', { name: 'Another tool', checked: true })).toBeTruthy()
  fireEvent.click(harnesses.getByRole('radio', { name: 'Claude Code' }))
  const filter = start.getByRole('searchbox')
  fireEvent.change(filter, { target: { value: 'opus 5.5' } })
  expect(start.queryByRole('checkbox', { name: 'ChatGPT Plus' })).toBeNull()
  const claude = start.getByRole('checkbox', { name: 'Claude Pro' })
  expect(claude.getAttribute('aria-description')).toContain('Claude Haiku 5.5')
  fireEvent.click(claude)
  const status = start.getByRole('status')
  expect(status.textContent).toMatch(/^8\/8 roles covered.*Add an access from another model family/)
  fireEvent.change(filter, { target: { value: 'OpenAI' } })
  fireEvent.click(start.getByRole('checkbox', { name: /^ChatGPT Plus/ }))
  expect(status.textContent).toMatch(/with a backup quota$/)
  const team = within(start.getByRole('list', { name: 'Your team' })).getAllByRole('listitem')
  const planned = optimize({ ...DEFAULT_SELECTION, goal: 'coding', accessIds: ['claude-pro', 'chatgpt-plus'] })
  expect(team.map((el) => el.textContent)).toEqual([
    `Leads ${modelLabel(planned.assignments.find((a) => a.role === 'orchestrator')!.primary)}`,
    `Codes ${modelLabel(planned.assignments.find((a) => a.role === 'coding')!.primary)}`,
    `Researches ${modelLabel(planned.assignments.find((a) => a.role === 'research')!.primary)}`,
    expect.stringMatching(/^Reviews the code (Claude|GPT)/),
  ])
  expect(loadSelection()).toBeNull()
  fireEvent.click(build)
  expect(screen.getByRole('button', { name: 'Schematic', pressed: true })).toBe(document.activeElement)
  expect(loadSelection()).toEqual({
    ...DEFAULT_SELECTION,
    goal: 'coding',
    harness: 'claude-code',
    accessIds: ['claude-pro', 'chatgpt-plus'],
  })
  fireEvent.click(screen.getByLabelText('Undo'))
  expect(screen.getByText('Example setup')).toBeTruthy()
  expect(loadSelection()).toBeNull()
  view.unmount()
  render(<App />)
  expect(screen.getByRole('button', { name: 'Start', pressed: true })).toBeTruthy()
  expect(screen.getByText('Your team appears here')).toBeTruthy()
})

test('returning users start in Schematic and can revise access without losing constraints', () => {
  const saved = { ...DEFAULT_SELECTION, accessIds: ['claude-pro'], budget: 'free-only' as const }
  saveSelection(saved)
  render(<App />)
  expect(screen.getByRole('button', { name: 'Schematic', pressed: true })).toBeTruthy()
  fireEvent.click(screen.getByText('Start'))
  const start = within(screen.getByRole('main'))
  expect(start.getByRole('checkbox', { name: /^Claude Pro/, checked: true })).toBeTruthy()
  fireEvent.click(start.getByRole('checkbox', { name: /^Anthropic API/ }))
  expect(start.getByText(/Only Anthropic models can review Anthropic work/)).toBeTruthy()
  fireEvent.click(start.getByRole('checkbox', { name: /^Local Qwen4/ }))
  expect(start.queryByText(/Only Anthropic models can review/)).toBeNull()
  expect(loadSelection()).toEqual(saved)
  fireEvent.click(start.getByText('Build orchestration'))
  expect(loadSelection()).toEqual({ ...saved, accessIds: ['claude-pro', 'anthropic-api', 'local-qwen4'] })
  fireEvent.click(screen.getByLabelText('Undo'))
  expect(loadSelection()).toEqual(saved)
})

test('opening a link while editing Start replaces the draft with the shared setup', () => {
  render(<App />)
  fireEvent.click(screen.getByRole('checkbox', { name: 'ChatGPT Plus' }))
  history.replaceState(null, '', encodeSelection({ ...DEFAULT_SELECTION, accessIds: ['claude-pro'] }))
  fireEvent(window, new Event('hashchange'))
  expect(screen.getByRole('button', { name: 'Schematic', pressed: true })).toBeTruthy()
  fireEvent.click(screen.getByText('Start'))
  expect(screen.getByRole('checkbox', { name: 'Claude Pro', checked: true })).toBeTruthy()
  expect(screen.getByRole('checkbox', { name: 'ChatGPT Plus', checked: false })).toBeTruthy()
  expect(loadSelection()).toBeNull()
})

test('a shared link opens Schematic on mobile without saving the shared selection', () => {
  vi.stubGlobal('innerWidth', 390)
  history.replaceState(null, '', encodeSelection({ ...DEFAULT_SELECTION, goal: 'research' }))
  render(<App />)
  expect(screen.getByRole('button', { name: 'Schematic', pressed: true })).toBeTruthy()
  expect(screen.getByText(/Shared setup/)).toBeTruthy()
  expect(document.getElementById('chip-goal')?.textContent).toContain('Research & Analysis')
  openPanel('goal')
  expect(screen.getByRole('radio', { name: 'Research & Analysis', checked: true })).toBeTruthy()
  expect(loadSelection()).toBeNull()
})

test.each(['Schematic', 'Export'])('the %s tab shows the plan described in Start, and Undo takes it back', (tab) => {
  render(<App />)
  fireEvent.click(screen.getByRole('checkbox', { name: 'GitHub Copilot Pro' }))
  fireEvent.click(screen.getByText(tab))
  expect(loadSelection()).toMatchObject({ accessIds: ['copilot-pro'], harness: 'generic' })
  expect(screen.queryByText('Example setup')).toBeNull()
  fireEvent.click(screen.getByLabelText('Undo'))
  expect(screen.getByText('Example setup')).toBeTruthy()
  expect(loadSelection()).toBeNull()
})

test('a tab leaves the plan alone while Start has no access', () => {
  render(<App />)
  fireEvent.click(screen.getByRole('radio', { name: 'Coding' }))
  fireEvent.click(screen.getByText('Schematic'))
  expect(screen.getByText('Example setup')).toBeTruthy()
  expect(screen.getByText(/need at least one access.*Editing this plan discards them/)).toBeTruthy()
  expect(loadSelection()).toBeNull()
  fireEvent.click(screen.getByText('Start'))
  expect(screen.getByRole('radio', { name: 'Coding', checked: true })).toBeTruthy()
})

test('a typical setup fills in Start, which the user can then adjust', () => {
  render(<App />)
  const typical = within(screen.getByRole('group', { name: 'Typical setups' }))
  expect(typical.getAllByRole('button').map((b) => b.textContent)).toEqual(['Balanced team', 'Free first', 'Local only'])
  fireEvent.click(typical.getByText('Free first'))
  expect(typical.getByRole('button', { name: 'Free first', pressed: true })).toBeTruthy()
  expect(screen.getByRole('checkbox', { name: 'Antigravity Free', checked: true })).toBeTruthy()
  expect(screen.getByRole('radio', { name: 'Antigravity', checked: true })).toBeTruthy()
  expect(loadSelection()).toBeNull()
  fireEvent.click(screen.getByRole('checkbox', { name: 'Claude Pro' }))
  fireEvent.click(screen.getByText('Build orchestration'))
  expect(loadSelection()).toMatchObject({ budget: 'free-only', accessIds: ['antigravity-free', 'opencode-free', 'local-muse-glimmer', 'claude-pro'] })
})

test('Start keeps the usual plans in sight and the others one button away', () => {
  render(<App />)
  const box = (name: string) => screen.queryByRole('checkbox', { name })
  for (const a of ACCESSES) expect(!!box(a.label), a.id).toBe(!!a.common)
  const more = screen.getByRole('button', { name: /^More providers/ })
  // Every provider that waits there is named, so nobody has to open it to find out.
  for (const p of PROVIDERS.filter((x) => !x.accesses.some((a) => a.common))) expect(more.textContent).toContain(p.label)
  expect(more.getAttribute('aria-expanded')).toBe('false')
  fireEvent.click(more)
  expect(more.getAttribute('aria-expanded')).toBe('true')
  for (const a of ACCESSES) expect(box(a.label), a.id).toBeTruthy()
  // The new rows follow the button, so the next Tab enters them.
  expect(more.compareDocumentPosition(box('Kimi Pro')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  fireEvent.click(box('Kimi Pro')!)
  fireEvent.click(more)
  expect((box('Kimi Pro') as HTMLInputElement).checked).toBe(true)
  expect(box('Kimi Max')).toBeNull()
  // A row that the user unticks does not vanish under the pointer.
  fireEvent.click(box('Kimi Pro')!)
  expect((box('Kimi Pro') as HTMLInputElement).checked).toBe(false)
})

test.each([
  ['codex', 'ChatGPT Plus'],
  ['grok build', 'X Subscription Super'],
  ['moonshot', 'Kimi Ultra'],
  ['max kimi', 'Kimi Max'],
  ['glm-5.4', 'OpenCode Go'],
  ['openrouter', 'OpenRouter'],
])('a search for "%s" finds %s in Start and in Stack', (query, label) => {
  render(<App />)
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: query } })
  expect(screen.getByRole('checkbox', { name: label })).toBeTruthy()
  expect(screen.queryByRole('button', { name: /More providers/ })).toBeNull()
  fireEvent.click(screen.getByText('Schematic'))
  openPanel('stack')
  fireEvent.change(screen.getByLabelText('Search stack'), { target: { value: query } })
  expect(screen.getAllByRole('checkbox', { name: new RegExp('^' + label) }).length).toBeGreaterThan(0)
})

test('Stack shows the providers in use, and the others one button away', () => {
  saveSelection({ ...DEFAULT_SELECTION, accessIds: ['claude-pro', 'x-super'] })
  render(<App />)
  openPanel('stack')
  const panel = within(screen.getByRole('dialog'))
  const groups = () => [...document.querySelectorAll('aside details summary')].map((s) => s.firstChild!.nextSibling!.textContent)
  expect(groups()).toContain('SpaceXSI (xAI)')
  expect(groups()).not.toContain('MiniMax')
  const used = panel.getByRole('checkbox', { name: /^X Subscription Super/, hidden: true })
  expect(used.closest('label')!.textContent).toContain(ACCESSES.find((a) => a.id === 'x-super')!.notes?.[0] ?? '')
  fireEvent.click(used)
  expect(groups()).toContain('SpaceXSI (xAI)')
  fireEvent.click(panel.getByRole('button', { name: /^More providers/ }))
  for (const p of PROVIDERS) expect(groups()).toContain(p.label)
  fireEvent.click(panel.getByRole('button', { name: 'Fewer providers' }))
  expect(groups()).not.toContain('MiniMax')
})

test('an access with a single model names it without a tooltip', () => {
  render(<App />)
  expect(screen.getByRole('checkbox', { name: 'DeepSeek API' }).closest('label')!.textContent).toContain('DeepSeek V4.1 Flash')
})

test('a typical setup is no longer selected once the user changes any part of it', () => {
  render(<App />)
  const local = () => within(screen.getByRole('group', { name: 'Typical setups' })).getByText('Local only')
  fireEvent.click(local())
  expect(local().getAttribute('aria-pressed')).toBe('true')
  fireEvent.click(screen.getByRole('radio', { name: 'Cursor' }))
  expect(local().getAttribute('aria-pressed')).toBe('false')
})

test('each budget says what it does, and undo restores the previous one', () => {
  renderExample()
  openPanel('limits')
  const budget = () => screen.getByRole('combobox', { name: 'Budget' })
  expect(budget().getAttribute('aria-describedby')).toBe('budget-effect')
  expect(screen.getByText(/Light work goes to cheaper models/)).toBeTruthy()
  fireEvent.change(budget(), { target: { value: 'free-only' } })
  expect(loadSelection()?.budget).toBe('free-only')
  expect(screen.getByText(/Never pays per use, and picks lighter models at a lower effort if you have no subscription\./)).toBeTruthy()
  fireEvent.click(screen.getByLabelText('Undo'))
  openPanel('limits')
  expect((budget() as HTMLSelectElement).value).toBe(DEFAULT_SELECTION.budget)
})

test('the local context length shows with a local model only, a custom one included', () => {
  const local = { id: 'my/local', kind: 'local', family: 'other', trainsOnData: 'unknown', capabilities: flatRatings(3) } as const
  const shown = (patch: Partial<UserSelection>) => {
    saveSelection({ ...DEFAULT_SELECTION, ...patch })
    const view = render(<App />)
    openPanel('limits')
    const found = !!screen.queryByLabelText('Local context length')
    const own = screen.queryByText(/keeps its own length/)?.textContent
    view.unmount()
    return [found, own]
  }
  expect(shown({})).toEqual([false, undefined])
  expect(shown({ customModels: [{ ...local, kind: 'api' }] })).toEqual([false, undefined])
  expect(shown({ accessIds: ['claude-pro', 'local-qwen4'] })).toEqual([true, undefined])
  expect(shown({ customModels: [local] })).toEqual([true, undefined])
  expect(shown({ customModels: [{ ...local, contextTokens: 40_000 }] })).toEqual([true, 'my/local keeps its own length, 40,000 tokens.'])
})

test('a custom model needs a name, an access and a family, and starts with cautious values', () => {
  renderExample()
  openPanel('stack')
  const more = screen.getByText('Context, data policy and ratings').closest('details')!
  expect(more.open).toBe(false)
  const add = (id: string, kind?: string) => {
    fireEvent.change(screen.getByLabelText('Model ID'), { target: { value: id } })
    if (kind) fireEvent.change(screen.getByLabelText('Access'), { target: { value: kind } })
    fireEvent.click(screen.getByText('Add model'))
    return loadSelection()!.customModels.at(-1)
  }
  const cautious = { family: 'other', trainsOnData: 'unknown', capabilities: flatRatings(3) }
  // The first access is the one that never clears anything by itself.
  expect(add('acme/cloud')).toEqual({ id: 'acme/cloud', kind: 'api', contextTokens: 65536, ...cautious })
  expect(add('acme/plan', 'subscription')).toEqual({ id: 'acme/plan', kind: 'subscription', contextTokens: 65536, ...cautious })
  expect(add('acme/local', 'local')).toEqual({ id: 'acme/local', kind: 'local', ...cautious })
  expect(optimize(loadSelection()!).protectedLane.map((r) => r.nativeId)).toEqual(['acme/local'])
  fireEvent.change(screen.getByLabelText('Context tokens'), { target: { value: '200000' } })
  fireEvent.change(screen.getByLabelText('coding'), { target: { value: '5' } })
  fireEvent.click(screen.getByLabelText(/offers a training opt-out/))
  expect(add('acme/tuned', 'free')).toEqual({
    id: 'acme/tuned', kind: 'free', family: 'other', contextTokens: 200_000, trainsOnData: 'opt-out', capabilities: { ...flatRatings(3), coding: 5 },
  })
  // A browser cannot show an error inside a closed section, so the section opens first.
  fireEvent.invalid(screen.getByLabelText('coding'))
  expect(more.open).toBe(true)
})

test('pinning a research alternative survives reload and can be undone in the inspector', () => {
  const view = renderExample()
  fireEvent.click(document.getElementById('role:research')!)
  fireEvent.click(screen.getAllByText('Pin route')[0])
  expect(loadSelection()?.pinnedRoutes.research).toBeTruthy()
  view.unmount()
  render(<App />)
  fireEvent.click(document.getElementById('role:research')!)
  fireEvent.click(screen.getByText('Restore automatic routing'))
  expect(loadSelection()?.pinnedRoutes.research).toBeUndefined()
})

test('Limits accepts training confirmations for sensitive tasks', () => {
  renderExample()
  openPanel('limits')
  const confirmations = screen.getAllByLabelText(/I opted out of training/)
  fireEvent.click(confirmations[0])
  expect(loadSelection()?.trainingOptOutIds).toHaveLength(1)
  fireEvent.click(confirmations[0])
  expect(loadSelection()?.trainingOptOutIds).toEqual([])
})

test('Reset restores the example instead of saving it as a personal setup', () => {
  saveSelection({ ...DEFAULT_SELECTION, accessIds: ['claude-pro'] })
  const view = render(<App />)
  fireEvent.click(screen.getByLabelText('Reset'))
  expect(screen.getByText('Example setup')).toBeTruthy()
  expect(loadSelection()).toBeNull()
  fireEvent.click(screen.getByLabelText('Undo'))
  expect(loadSelection()?.accessIds).toEqual(['claude-pro'])
  view.unmount()
})

test('Reset closes the inspector when a repeated basin disappears', () => {
  vi.stubGlobal('innerWidth', 1440)
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(1440)
  saveSelection(EXAMPLES.find((p) => p.id === 'research-desk')!.selection)
  render(<App />)
  const repeat = document.getElementById('rev:anthropic:2')!
  fireEvent.click(repeat)
  expect(screen.getByLabelText('Route inspector')).toBeTruthy()
  const reset = screen.getByLabelText('Reset')
  reset.focus()
  fireEvent.click(reset)
  expect(document.getElementById(repeat.id)).toBeNull()
  expect(screen.queryByLabelText('Route inspector')).toBeNull()
  expect(document.activeElement).toBe(reset)
})

test.each(['#chip-goal', '[id="role:complex"]'])('Reset keeps the focus when %s, which opened the panel, stays', (opener) => {
  vi.stubGlobal('innerWidth', 1440)
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(1440)
  renderExample()
  fireEvent.click(document.querySelector(opener)!)
  const reset = screen.getByLabelText('Reset')
  reset.focus()
  fireEvent.click(reset)
  expect(document.querySelector('.popover,.inspector')).toBeNull()
  expect(document.activeElement).toBe(reset)
})

test.each(['#chip-stack', '[id="role:complex"]'])('Escape from outside a panel returns the focus to %s', (opener) => {
  vi.stubGlobal('innerWidth', 1440)
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(1440)
  renderExample()
  fireEvent.click(document.querySelector(opener)!)
  const outside = screen.getByText('Simulate a task')
  outside.focus()
  fireEvent.keyDown(outside, { key: 'Escape' })
  expect(document.querySelector('.popover,.inspector')).toBeNull()
  expect(document.activeElement).toBe(document.querySelector(opener))
  // With nothing to close, Escape leaves the focus alone.
  outside.focus()
  fireEvent.keyDown(outside, { key: 'Escape' })
  expect(document.activeElement).toBe(outside)
})

test.each([
  ['#chip-stack', 'Export'],
  ['[id="role:complex"]', 'Reviews'],
])('Escape leaves the focus alone once %s is gone, after a click on %s', (opener, name) => {
  vi.stubGlobal('innerWidth', 1440)
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(1440)
  renderExample()
  fireEvent.click(document.querySelector(opener)!)
  const current = screen.getByText(name)
  current.focus()
  fireEvent.click(current)
  expect(document.querySelector(`:not([hidden] *)${opener}`)).toBeNull()
  fireEvent.keyDown(current, { key: 'Escape' })
  expect(document.querySelector('.popover,.inspector')).toBeNull()
  expect(document.activeElement).toBe(current)
})

test('the simulator sends any task to the chosen type of work', () => {
  renderExample()
  fireEvent.click(screen.getByText('Simulate a task'))
  const work = screen.getByLabelText('Type of work') as HTMLSelectElement
  expect([...work.options].map((o) => o.text)).toEqual([
    'Auto-detect work', 'Direct work', 'Design & UI', 'Standard coding', 'Complex coding', 'Architecture', 'Writing', 'Research', 'Mechanical',
  ])
  fireEvent.change(screen.getByLabelText('Task'), { target: { value: 'Corrige la fuite' } })
  fireEvent.click(screen.getByText('Simulate'))
  const trace = within(screen.getByLabelText('Simulation trace'))
  expect(trace.getByText('Orchestrator triages the request')).toBeTruthy()
  fireEvent.change(work, { target: { value: 'architecture' } })
  expect(trace.queryByText('Orchestrator triages the request')).toBeNull()
  fireEvent.click(screen.getByText('Simulate'))
  expect(trace.getByText('Classified as Architecture')).toBeTruthy()
  // A sample brings its own type of work.
  const sample = screen.getByLabelText('Sample task') as HTMLSelectElement
  fireEvent.change(sample, { target: { value: sample.options[0].value } })
  expect(work.value).toBe('')
})

test('model label search finds matching access and survives exporting', () => {
  renderExample()
  openPanel('stack')
  fireEvent.change(screen.getByLabelText('Search stack'), { target: { value: 'Opus 5.5' } })
  expect(screen.getByLabelText(/^Claude Pro/)).toBeTruthy()
  expect(screen.queryByLabelText(/^ChatGPT Plus/)).toBeNull()
  fireEvent.click(screen.getByText('Export'))
  fireEvent.click(screen.getByText('Schematic'))
  expect((screen.getByLabelText('Search stack') as HTMLInputElement).value).toBe('Opus 5.5')
})

test('simulation keeps the active fallback and trace when other fallbacks are hidden', () => {
  saveSelection({ ...DEFAULT_SELECTION, harness: 't3-code' })
  render(<App />)
  fireEvent.click(backups())
  fireEvent.click(screen.getByText('Simulate a task'))
  fireEvent.click(screen.getByLabelText('Primary unavailable'))
  fireEvent.click(screen.getByText('Simulate'))
  fireEvent.click(screen.getByText('Step'))
  expect(screen.getByRole('heading', { name: /Fallback activates/ })).toBeTruthy()
  fireEvent.click(screen.getByText('Step'))
  expect(document.querySelectorAll('.node.fallback')).toHaveLength(1)
  expect(document.querySelector('path.fallback.trace')).toBeTruthy()
  // Seven specialists, less the one whose replacement drains through the fallback review.
  expect(document.querySelectorAll('path.review')).toHaveLength(6)
  expect(document.querySelectorAll('path.fallback-review')).toHaveLength(1)
  fireEvent.click(screen.getByText('Export'))
  fireEvent.click(screen.getByText('Schematic'))
  expect(document.querySelector('path.fallback.trace')).toBeTruthy()
  fireEvent.click(screen.getByLabelText('Primary unavailable'))
  expect(document.querySelector('.node.fallback')).toBeNull()
})

test('mobile playback follows a paid review down the vertical river and keeps every route in sight', () => {
  vi.stubGlobal('innerWidth', 390)
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(390)
  saveSelection({
    ...DEFAULT_SELECTION,
    harness: 't3-code',
    accessIds: ['claude-max', 'chatgpt-plus', 'anthropic-api'],
    pinnedRoutes: { complex: 'claude-max/claude-fable-5-2' },
  })
  render(<App />)
  expect(document.querySelector('.table.tall')).toBeTruthy()
  const routes = () => [document.querySelectorAll('.node.specialist').length, document.querySelectorAll('.node.reviewer').length > 0]
  expect(routes()).toEqual([7, true])
  fireEvent.click(screen.getByText('Simulate a task'))
  fireEvent.click(screen.getByLabelText('Quota exhausted'))
  fireEvent.click(screen.getByText('Simulate'))
  fireEvent.click(screen.getByText('Step'))
  fireEvent.click(screen.getByText('Step'))
  expect(document.querySelector('.node.active')?.id).toBe('fallback:complex')
  fireEvent.click(screen.getByText('Step'))
  const reviewer = document.querySelector<HTMLElement>('.node.active')!
  expect(reviewer.classList.contains('reviewer')).toBe(true)
  expect(reviewer.id).toMatch(/^rev:/)
  expect(within(reviewer).getByText('Asks first')).toBeTruthy()
  expect(screen.getByText('Payment approval required')).toBeTruthy()
  fireEvent.click(screen.getByText('Step'))
  expect(document.querySelector('.node.active')?.id).not.toBe(reviewer.id)
  expect(routes()).toEqual([7, true])
})

test('sensitive input identifies the blocked step on the active node', () => {
  renderExample()
  fireEvent.click(screen.getByText('Simulate a task'))
  fireEvent.click(screen.getByLabelText('Sensitive input'))
  fireEvent.click(screen.getByText('Simulate'))
  expect(screen.getByLabelText('Blocked').closest('button')?.id).toBe('orchestrator')
  expect(within(screen.getByLabelText('Simulation trace')).getByText(/No orchestrator is available/)).toBeTruthy()
})

test('hash changes preview a sanitized setup and Undo restores saved work', () => {
  saveSelection({ ...DEFAULT_SELECTION, budget: 'performance' })
  render(<App />)
  history.replaceState(null, '', encodeSelection({ ...DEFAULT_SELECTION, trainingOptOutIds: ['claude-pro'] }))
  fireEvent(window, new Event('hashchange'))
  expect(screen.getByText(/Shared setup/)).toBeTruthy()
  openPanel('limits')
  expect((screen.getByLabelText('Budget') as HTMLSelectElement).value).toBe('balanced')
  expect(screen.getAllByLabelText(/I opted out/).every((el) => !(el as HTMLInputElement).checked)).toBe(true)
  expect(loadSelection()?.budget).toBe('performance')
  fireEvent.click(screen.getByLabelText('Undo'))
  openPanel('limits')
  expect((screen.getByLabelText('Budget') as HTMLSelectElement).value).toBe('performance')
  history.replaceState(null, '', '#bad')
  fireEvent(window, new Event('hashchange'))
  expect(screen.getByText(/Unable to open this link/)).toBeTruthy()
})

test('draft exports show each blocking reason and remedy above the files', () => {
  const selection = { ...DEFAULT_SELECTION, accessIds: [] }
  saveSelection(selection)
  render(<App />)
  fireEvent.click(screen.getByText('Export'))
  const banner = screen.getByLabelText('Blocking warnings')
  for (const warning of optimize(selection).diagnostics.warnings.filter((w) => w.severity === 'critical')) {
    expect(banner.textContent).toContain(warning.message)
    expect(banner.textContent).toContain(warning.remedy)
  }
  expect(screen.getByText('Download draft bundle (.zip)')).toBeTruthy()
})

test('custom opt-outs use the custom access namespace and removal clears trust', () => {
  saveSelection({
    ...DEFAULT_SELECTION,
    customModels: [
      {
        id: 'team-model',
        kind: 'api',
        family: 'other',
        contextTokens: 65536,
        trainsOnData: 'opt-out',
        capabilities: { reasoning: 3, coding: 3, agentic: 3, design: 3, writing: 3, research: 3, speed: 3 },
      },
    ],
  })
  render(<App />)
  openPanel('limits')
  fireEvent.click(screen.getByLabelText('I opted out of training for team-model'))
  expect(loadSelection()?.trainingOptOutIds).toEqual(['custom:team-model'])
  openPanel('stack')
  fireEvent.click(screen.getByLabelText('Remove team-model'))
  expect(loadSelection()?.trainingOptOutIds).toEqual([])
})

test('the backup gauge returns from Reviews with backups visible', () => {
  renderExample()
  for (const initial of [true, false]) {
    if (!initial) fireEvent.click(backups())
    expect(backups().getAttribute('aria-checked')).toBe(String(initial))
    fireEvent.click(screen.getByText('Reviews'))
    fireEvent.click(screen.getByRole('button', { name: /roles with a backup quota/ }))
    expect(backups().getAttribute('aria-checked')).toBe('true')
    expect(screen.getByText('Routes').getAttribute('aria-pressed')).toBe('true')
    expect(document.querySelectorAll('.node.fallback').length).toBeGreaterThan(0)
  }
})

test('Escape on the window closes a panel and restores focus', () => {
  renderExample()
  for (const id of ['preset', 'goal', 'harness', 'stack', 'limits'] as const) {
    const chip = document.getElementById('chip-' + id)!
    chip.focus()
    openPanel(id)
    expect(chip.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByLabelText('Close configuration')).toBe(document.activeElement)
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByLabelText('Close configuration')).toBeNull()
    expect(document.activeElement).toBe(chip)
  }
  const basin = document.getElementById('role:research')!
  basin.focus()
  fireEvent.click(basin)
  expect(screen.getByLabelText('Close inspector')).toBe(document.activeElement)
  fireEvent.keyDown(window, { key: 'Escape' })
  expect(document.activeElement).toBe(document.getElementById('role:research'))
})

test('modal panels keep Tab inside', () => {
  // jsdom lays nothing out, so every control would count as hidden.
  vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList)
  renderExample()
  const trapped = (panel: HTMLElement) => {
    const controls = [...panel.querySelectorAll<HTMLElement>('button:enabled,input:enabled,select:enabled,summary,a[href]')]
    expect(panel.getAttribute('aria-modal')).toBe('true')
    controls.at(-1)!.focus()
    fireEvent.keyDown(window, { key: 'Tab' })
    expect(document.activeElement).toBe(controls[0])
    fireEvent.keyDown(window, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(controls.at(-1))
    document.getElementById('chip-goal')!.focus()
    fireEvent.keyDown(window, { key: 'Tab' })
    expect(panel.contains(document.activeElement)).toBe(true)
  }
  openPanel('limits')
  trapped(screen.getByRole('dialog', { name: 'Limits' }))
  fireEvent.click(document.getElementById('role:research')!)
  trapped(screen.getByRole('dialog', { name: 'Route inspector' }))
})

test('the sensitive data warning takes focus to confirmations in Limits', async () => {
  renderExample()
  // jsdom does not implement native modal methods.
  const dialog = document.querySelector('dialog')!
  dialog.showModal = () => {
    dialog.open = true
  }
  dialog.close = () => {
    dialog.open = false
  }
  fireEvent.click(screen.getByRole('button', { name: /^\d+ warnings?/ }))
  fireEvent.click(screen.getByText(/No route is cleared for sensitive data/))
  await waitFor(() => expect(document.activeElement?.id).toBe('opt-outs'))
  expect(screen.getByRole('dialog', { name: 'Limits' }).getAttribute('aria-modal')).toBe('true')
})

test('an opt-out that is not a simple setting says what to do before the user confirms it', () => {
  saveSelection({ ...DEFAULT_SELECTION, accessIds: ['vercel-pass', 'claude-pro'] })
  render(<App />)
  openPanel('limits')
  const noteOf = (name: string) => document.getElementById(screen.getByLabelText(name).getAttribute('aria-describedby') ?? '')
  expect(noteOf('I opted out of training for Vercel Token Pass')?.textContent).toContain('Use a key restricted to Token Pass.')
  expect(noteOf('I opted out of training for Claude Pro')).toBeNull()
})

test('removing an access in Stack forgets its training opt-out', () => {
  renderExample()
  openPanel('limits')
  fireEvent.click(screen.getByLabelText('I opted out of training for ChatGPT Plus'))
  openPanel('stack')
  fireEvent.change(screen.getByLabelText('Search stack'), { target: { value: 'ChatGPT Plus' } })
  fireEvent.click(screen.getByLabelText(/^ChatGPT Plus/))
  fireEvent.click(screen.getByLabelText(/^ChatGPT Plus/))
  expect(loadSelection()?.accessIds).toContain('chatgpt-plus')
  openPanel('limits')
  expect((screen.getByLabelText('I opted out of training for ChatGPT Plus') as HTMLInputElement).checked).toBe(false)
})

test.each(['goal', 'harness'] as const)('Tab stays inside the %s dialog, where one radio is the last stop', (panel) => {
  vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList)
  renderExample()
  openPanel(panel)
  const close = screen.getByLabelText('Close configuration')
  const checked = screen.getByRole('radio', { checked: true })
  expect(screen.getAllByRole('radio').at(-1)).not.toBe(checked)
  expect(document.activeElement).toBe(close)
  checked.focus()
  expect(fireEvent.keyDown(window, { key: 'Tab' })).toBe(false)
  expect(document.activeElement).toBe(close)
  expect(fireEvent.keyDown(window, { key: 'Tab', shiftKey: true })).toBe(false)
  expect(document.activeElement).toBe(checked)
})

test.each([390, 1440])('repeated reviewers stay distinct and return focus at %i px', (width) => {
  vi.stubGlobal('innerWidth', width)
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(width)
  renderExample()
  const basins = [...document.querySelectorAll<HTMLElement>('.node.reviewer')]
  const families = optimize(DEFAULT_SELECTION).review.length
  expect(basins.length).toBeGreaterThan(families)
  expect(new Set(basins.map((b) => b.id)).size).toBe(basins.length)
  const repeat = basins.find((el) => /^rev:\w+:\d+$/.test(el.id))!
  const first = document.getElementById(repeat.id.split(':').slice(0, 2).join(':'))!
  expect(repeat.getAttribute('aria-description')).toMatch(/^Work from /)
  expect(repeat.getAttribute('aria-description')).not.toBe(first.getAttribute('aria-description'))
  fireEvent.click(repeat)
  expect(repeat.getAttribute('aria-pressed')).toBe('true')
  expect(first.getAttribute('aria-pressed')).toBe('false')
  expect(document.activeElement).toBe(screen.getByLabelText('Close inspector'))
  fireEvent.keyDown(window, { key: 'Escape' })
  expect(document.activeElement).toBe(repeat)
  fireEvent.click(screen.getByRole('button', { name: new RegExp(`/${families} families reviewed`) }))
  expect(screen.getByLabelText('Review Matrix').querySelectorAll('article')).toHaveLength(families)
  fireEvent.click(screen.getByText('Routes'))
  expect(document.getElementById(repeat.id)?.getAttribute('aria-description')).toBe(repeat.getAttribute('aria-description'))
})

test.each([390, 1440])('a simulated reviewer only replaces the header of the basin reached at %i px', (width) => {
  vi.stubGlobal('innerWidth', width)
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(width)
  renderExample()
  fireEvent.click(screen.getByText('Simulate a task'))
  fireEvent.change(screen.getByLabelText('Task'), { target: { value: 'Design a checkout page and review it before release.' } })
  fireEvent.click(screen.getByLabelText(/Close Design & UI gate/))
  const basins = [...document.querySelectorAll<HTMLElement>('.node.reviewer[id^="rev:anthropic"]')]
  expect(basins).toHaveLength(2)
  const names = basins.map((b) => b.querySelector('strong')!.textContent)
  expect(names[0]).not.toBe(names[1])
  for (const [i, basin] of basins.entries()) {
    fireEvent.click(basin)
    const inspector = screen.getByLabelText('Route inspector')
    expect(inspector.querySelector('.headline')?.textContent).toBe(names[i])
    expect(within(inspector).getByLabelText('Review in this simulation').textContent).toContain(names[0])
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(document.activeElement).toBe(basin)
  }
})

test('a reviewer that only a simulation reaches can be inspected', () => {
  saveSelection({
    ...DEFAULT_SELECTION,
    harness: 't3-code',
    budget: 'performance',
    accessIds: ['mistral-api', 'openai-api', 'google-ai-pro'],
  })
  render(<App />)
  expect(document.getElementById('rev:mistral')).toBeNull()
  fireEvent.click(screen.getByText('Simulate a task'))
  fireEvent.click(screen.getByLabelText('Sensitive input'))
  fireEvent.click(screen.getByLabelText('Primary unavailable'))
  fireEvent.click(screen.getByText('Simulate'))
  const basin = document.getElementById('rev:mistral')!
  fireEvent.click(basin)
  const inspector = screen.getByLabelText('Route inspector')
  expect(basin.getAttribute('aria-pressed')).toBe('true')
  expect(inspector.textContent).toContain('simulation only')
  expect(within(inspector).getByLabelText('Review in this simulation').textContent).toContain('GPT-6.2 Sol')
  expect(inspector.querySelector('.inspector-head')?.textContent).toMatch(/(low|medium|high|max) effort/)
  expect(inspector.textContent).not.toContain('Planned review')
  expect(inspector.textContent).not.toContain('Roles reviewed for this family')
  expect(inspector.textContent).not.toContain('Nothing in your stack')
})

test('the inspector of a backup shows who reviews that backup, not the primary', () => {
  const selection = { ...DEFAULT_SELECTION, harness: 'opencode' as const, accessIds: ['copilot-pro-plus', 'local-muse-glimmer'] }
  const plan = optimize(selection)
  const backup = plan.assignments.find((a) => a.role === 'complex')!.fallbacks[0]!.route
  const reviewer = plan.review.find((r) => r.authorFamily === backup.family)!.reviewers[0]!
  expect(reviewer.family).not.toBe(backup.family)
  saveSelection(selection)
  render(<App />)
  fireEvent.click(document.getElementById('fallback:complex')!)
  const heading = screen.getByText(/^Review if this backup writes/)
  expect(heading.nextElementSibling!.textContent).toContain(modelLabel(reviewer))
})

test('the catalog dialog links every source, grouped by what it says', () => {
  renderExample()
  const dialog = document.querySelector('dialog')!
  dialog.showModal = () => dialog.setAttribute('open', '')
  fireEvent.click(screen.getByRole('button', { name: /^Catalog/ }))
  const titles = [...dialog.querySelectorAll('summary')].map((s) => s.firstElementChild!.nextSibling!.textContent)
  expect(titles).toEqual(['Ratings', 'Models and prices', ...PROVIDERS.map((p) => p.label), 'Harnesses'])
  const links = new Set([...dialog.querySelectorAll('a')].map((a) => a.getAttribute('href')))
  expect(ACCESSES.flatMap((a) => a.evidence.sources).filter((url) => !links.has(url))).toEqual([])
})
