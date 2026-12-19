// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import App from '../src/App'
import { optimize } from '../src/engine'
import { encodeSelection, saveSelection, loadSelection } from '../src/state'
import { DEFAULT_SELECTION } from '../src/catalog'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  localStorage.clear()
  history.replaceState(null, '', '/')
})

test('suggested constraints change the export status and undo restores the prior policy', () => {
  render(<App />)
  fireEvent.change(screen.getByLabelText('Goal'), { target: { value: 'privacy' } })
  fireEvent.click(screen.getByText(/Apply suggested constraints/))
  expect(loadSelection()?.privacy).toBe('no-training')
  fireEvent.click(screen.getByText('Export Studio'))
  expect(screen.getByRole('heading', { level: 1 }).textContent).toContain('Draft orchestration')
  fireEvent.click(screen.getByLabelText('Undo'))
  expect(loadSelection()?.privacy).toBe(DEFAULT_SELECTION.privacy)
  expect(screen.getByRole('heading', { level: 1 }).textContent).toContain('ready')
})

test('pinning a research alternative survives reload and can be undone in the inspector', () => {
  const view = render(<App />)
  fireEvent.click(document.getElementById('role:research')!)
  fireEvent.click(screen.getAllByText('Pin route')[0])
  expect(loadSelection()?.pinnedRoutes.research).toBeTruthy()
  view.unmount()
  render(<App />)
  fireEvent.click(document.getElementById('role:research')!)
  fireEvent.click(screen.getByText('Restore automatic routing'))
  expect(loadSelection()?.pinnedRoutes.research).toBeUndefined()
})

test('standard privacy accepts training confirmations for sensitive tasks', () => {
  render(<App />)
  const confirmations = screen.getAllByLabelText(/I opted out of training/)
  fireEvent.click(confirmations[0])
  expect(loadSelection()?.privacy).toBe('standard')
  expect(loadSelection()?.trainingOptOutIds).toHaveLength(1)
  fireEvent.click(confirmations[0])
  expect(loadSelection()?.trainingOptOutIds).toEqual([])
})

test('the privacy goal keeps a stricter local-only policy', () => {
  render(<App />)
  fireEvent.change(screen.getByLabelText('Privacy'), { target: { value: 'local-only' } })
  fireEvent.change(screen.getByLabelText('Goal'), { target: { value: 'privacy' } })
  expect(screen.queryByText(/Apply suggested constraints/)).toBeNull()
  expect(loadSelection()?.privacy).toBe('local-only')
})

test('model label search finds matching access and survives exporting', () => {
  render(<App />)
  fireEvent.change(screen.getByLabelText('Search stack'), { target: { value: 'Opus 5.5' } })
  expect(screen.getByLabelText(/^Claude Pro/)).toBeTruthy()
  expect(screen.queryByLabelText(/^ChatGPT Plus/)).toBeNull()
  fireEvent.click(screen.getByText('Export Studio'))
  fireEvent.click(screen.getByText('Workspace'))
  expect((screen.getByLabelText('Search stack') as HTMLInputElement).value).toBe('Opus 5.5')
})

test('simulation keeps the active fallback and trace when other fallbacks are hidden', () => {
  render(<App />)
  fireEvent.click(screen.getByText('Show fallbacks'))
  fireEvent.click(screen.getByText('Task simulator'))
  fireEvent.click(screen.getByLabelText('Primary unavailable'))
  fireEvent.click(screen.getByText('Simulate'))
  fireEvent.click(screen.getByText('Step'))
  expect(screen.getByText(/Fallback activates/)).toBeTruthy()
  fireEvent.click(screen.getByText('Step'))
  expect(document.querySelectorAll('.node.fallback')).toHaveLength(1)
  expect(document.querySelector('path.fallback.trace')).toBeTruthy()
  expect(document.querySelectorAll('path.review')).toHaveLength(7)
  expect(document.querySelectorAll('path.fallback-review')).toHaveLength(1)
  fireEvent.click(screen.getByText('Export Studio'))
  fireEvent.click(screen.getByText('Workspace'))
  expect(document.querySelector('path.fallback.trace')).toBeTruthy()
  fireEvent.click(screen.getByLabelText('Primary unavailable'))
  expect(document.querySelector('.node.fallback')).toBeNull()
})

test('mobile playback reveals a paid review and preserves manually expanded routes', () => {
  vi.stubGlobal('innerWidth', 390)
  saveSelection({ ...DEFAULT_SELECTION, harness: 't3-code', accessIds: ['claude-max', 'chatgpt-plus', 'anthropic-api'] })
  render(<App />)
  const research = screen.getByLabelText('Research routes')
  expect(research.getAttribute('aria-expanded')).toBe('false')
  fireEvent.click(research)
  expect(document.getElementById('reviewer:research')).toBeTruthy()
  fireEvent.click(screen.getByText('Task simulator'))
  fireEvent.click(screen.getByLabelText('Quota exhausted'))
  fireEvent.click(screen.getByText('Simulate'))
  fireEvent.click(screen.getByText('Step'))
  fireEvent.click(screen.getByText('Step'))
  expect(document.querySelector('.node.active')?.id).toBe('fallback:complex')
  fireEvent.click(screen.getByText('Step'))
  expect(document.querySelector('.node.active')?.id).toBe('reviewer:complex')
  expect(screen.getByText('Payment approval required')).toBeTruthy()
  fireEvent.click(screen.getByText('Step'))
  expect(screen.getByLabelText('Complex coding routes').getAttribute('aria-expanded')).toBe('false')
  expect(research.getAttribute('aria-expanded')).toBe('true')
})

test('sensitive input identifies the blocked step on the active node', () => {
  render(<App />)
  fireEvent.click(screen.getByText('Task simulator'))
  fireEvent.click(screen.getByLabelText('Sensitive input'))
  fireEvent.click(screen.getByText('Simulate'))
  expect(screen.getByLabelText('Blocked').closest('button')?.id).toBe('orchestrator')
  expect(screen.getByText(/No orchestrator is available/)).toBeTruthy()
})

test('hash changes preview a sanitized setup and Undo restores saved work', () => {
  saveSelection({ ...DEFAULT_SELECTION, privacy: 'local-only' })
  render(<App />)
  history.replaceState(null, '', encodeSelection({ ...DEFAULT_SELECTION, trainingOptOutIds: ['claude-pro'] }))
  fireEvent(window, new Event('hashchange'))
  expect(screen.getByText(/Shared setup/)).toBeTruthy()
  expect((screen.getByLabelText('Privacy') as HTMLSelectElement).value).toBe('standard')
  expect(screen.getAllByLabelText(/I opted out/).every((el) => !(el as HTMLInputElement).checked)).toBe(true)
  expect(loadSelection()?.privacy).toBe('local-only')
  fireEvent.click(screen.getByLabelText('Undo'))
  expect((screen.getByLabelText('Privacy') as HTMLSelectElement).value).toBe('local-only')
  history.replaceState(null, '', '#bad')
  fireEvent(window, new Event('hashchange'))
  expect(screen.getByText(/Unable to open this link/)).toBeTruthy()
})

test('draft exports show each blocking reason and remedy above the files', () => {
  const selection = { ...DEFAULT_SELECTION, accessIds: [] }
  saveSelection(selection)
  render(<App />)
  fireEvent.click(screen.getByText('Export Studio'))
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
  fireEvent.click(screen.getByLabelText('I opted out of training for team-model'))
  expect(loadSelection()?.trainingOptOutIds).toEqual(['custom:team-model'])
  fireEvent.click(screen.getByLabelText('Remove team-model'))
  expect(loadSelection()?.trainingOptOutIds).toEqual([])
})

test('the fallback metric returns from Studio with fallbacks visible', () => {
  render(<App />)
  for (const initial of [true, false]) {
    if (!initial) fireEvent.click(screen.getByText('Show fallbacks'))
    fireEvent.click(screen.getByText('Export Studio'))
    fireEvent.click(screen.getByText(/with fallbacks/))
    expect(screen.getByText('Show fallbacks').getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByText('Workspace').getAttribute('aria-pressed')).toBe('true')
  }
})

test('Escape on the window closes the drawer and restores focus', () => {
  render(<App />)
  const trigger = screen.getByText('Configure', { selector: 'button' })
  trigger.focus()
  fireEvent.click(trigger)
  expect(screen.getByLabelText('Close configuration')).toBe(document.activeElement)
  fireEvent.keyDown(window, { key: 'Escape' })
  expect(document.activeElement).toBe(trigger)
})

test('the sensitive data warning takes focus to confirmations in the drawer', async () => {
  render(<App />)
  // jsdom does not implement native modal methods.
  const dialog = document.querySelector('dialog')!
  dialog.showModal = () => {
    dialog.open = true
  }
  dialog.close = () => {
    dialog.open = false
  }
  fireEvent.click(screen.getByText(/\d+ warnings?/))
  fireEvent.click(screen.getByText(/No route is cleared for sensitive data/))
  await waitFor(() => expect(document.activeElement?.id).toBe('opt-outs'))
  expect(screen.getByRole('dialog', { name: 'Configure' }).getAttribute('aria-modal')).toBe('true')
})
