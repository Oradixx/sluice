// @vitest-environment jsdom
import { afterEach, expect, test } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import App from '../src/App'
import { loadSelection } from '../src/state'
import { DEFAULT_SELECTION } from '../src/catalog'

afterEach(() => {
  cleanup()
  localStorage.clear()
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
