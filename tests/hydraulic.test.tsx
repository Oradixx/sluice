// @vitest-environment jsdom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import App from '../src/App'
import { DEFAULT_SELECTION } from '../src/catalog'
import { optimize } from '../src/engine'
import { layoutGraph } from '../src/graph'
import { DYES } from '../src/hydraulic/dyes'
import { layoutMap, pourMap, TABLE_ORDER, type Scene } from '../src/hydraulic/geometry'
import { createRelief } from '../src/hydraulic/relief'
import { SAMPLE_TASKS, simulate } from '../src/simulator'
import { loadSelection, saveSelection } from '../src/state'
import { custom } from './helpers'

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

function renderExample() {
  const view = render(<App />)
  fireEvent.click(screen.getByText(/Explore the balanced team preset/))
  return view
}
const lamp = () => screen.getByRole('button', { name: 'UV light' })
const gate = (role: string) => screen.getByLabelText(`Close ${role} gate to simulate unavailability`)
const task = () => screen.getByLabelText('Task') as HTMLInputElement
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

  test('the Complex coding gate closes and reopens although it shares its model with the orchestrator', () => {
    const plan = optimize(DEFAULT_SELECTION)
    const primary = (role: string) => plan.assignments.find((a) => a.role === role)!.primary.id
    expect(primary('complex')).toBe(primary('orchestrator'))
    renderExample()
    for (let turn = 0; turn < 2; turn++) {
      fireEvent.click(gate('Complex coding'))
      expect(checked('Primary unavailable')).toBe(true)
      expect(gate('Complex coding').getAttribute('aria-pressed')).toBe('true')
      expect(gate('Complex coding').title).toBe('Reopen the Complex coding gate')
      fireEvent.click(gate('Complex coding'))
      expect(checked('Primary unavailable')).toBe(false)
      expect(gate('Complex coding').getAttribute('aria-pressed')).toBe('false')
    }
  })

  test('a quota outage does not pretend that a click reopens the gate', () => {
    renderFailover()
    fireEvent.click(screen.getByText('Task simulator'))
    fireEvent.click(screen.getByLabelText('Quota exhausted'))
    fireEvent.click(screen.getByText('Simulate'))
    const stopped = screen.getByRole('button', { name: /^Close Complex coding gate .*already stopped: Quota empty/ })
    expect(stopped.getAttribute('aria-pressed')).toBe('false')
    expect(stopped.title).toContain('also mark its primary unavailable')
  })

  test('schematic rendering never repeats a React key', () => {
    const error = vi.spyOn(console, 'error')
    renderExample()
    fireEvent.click(gate('Complex coding'))
    for (let i = 0; i < 4; i++) fireEvent.click(screen.getByText('Step'))
    fireEvent.click(screen.getByText('List view'))
    fireEvent.click(screen.getByText('Review Matrix'))
    expect(error.mock.calls.filter((call) => /same key|unique "key"/.test(String(call[0])))).toEqual([])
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
    fireEvent.click(screen.getByText('Task simulator'))
    fireEvent.change(task(), { target: { value: 'Implement a new API endpoint for refunds' } })
    fireEvent.click(screen.getByLabelText('Quota exhausted'))
    fireEvent.click(screen.getByLabelText('Sensitive input'))
    fireEvent.click(gate('Writing'))
    expect(task().value).toBe('Implement a new API endpoint for refunds')
    expect(['Primary unavailable', 'Quota exhausted', 'Sensitive input'].map(checked)).toEqual([true, true, true])
    expect(screen.getByText(/Your task goes to Standard coding/)).toBeTruthy()
  })

  test('the direct work gate shuts and reopens even when nobody can take over', () => {
    renderExample()
    fireEvent.click(gate('Direct work'))
    expect(screen.getByText(/No orchestrator is available/)).toBeTruthy()
    expect(gate('Direct work').getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(gate('Direct work'))
    expect(checked('Primary unavailable')).toBe(false)
  })

  test('an uncovered role has a shut gate and a dry canal', () => {
    saveSelection({ ...DEFAULT_SELECTION, accessIds: [] })
    render(<App />)
    expect((gate('Research') as HTMLButtonElement).disabled).toBe(true)
    expect(document.getElementById('role:research')?.textContent).toContain('No route')
    expect(screen.getByText('families to review').parentElement?.textContent).toMatch(/^0/)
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

  test('a paid replacement asks for approval in the inspector', () => {
    saveSelection({
      ...DEFAULT_SELECTION,
      harness: 't3-code',
      accessIds: ['claude-max', 'anthropic-api'],
      requireIndependentReview: false,
      allowPaidFallback: true,
    })
    render(<App />)
    fireEvent.click(screen.getByText('Task simulator'))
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
    renderExample()
    fireEvent.click(gate('Direct work'))
    fireEvent.click(document.getElementById('orchestrator')!)
    const orchestration = screen.getByLabelText('Orchestration in this simulation')
    expect(orchestration.textContent).toContain('Nobody: the task is blocked')
    expect(orchestration.textContent).toContain('No orchestrator is available')
  })

  test('a fallback separates the active review from the planned one', () => {
    renderExample()
    fireEvent.click(gate('Complex coding'))
    fireEvent.click(document.getElementById('role:complex')!)
    expect(screen.getByText('Active review')).toBeTruthy()
    expect(screen.getByText(/^Planned review for the primary/)).toBeTruthy()
    fireEvent.click(document.getElementById('role:writing')!)
    expect(screen.queryByText('Active review')).toBeNull()
  })
})

describe('views and remedies', () => {
  test('the review matrix lists every entry of the plan', () => {
    renderExample()
    fireEvent.click(screen.getByText(/families reviewed/))
    const matrix = screen.getByLabelText('Review Matrix')
    expect(matrix.querySelectorAll('article')).toHaveLength(optimize(DEFAULT_SELECTION).review.length)
    fireEvent.click(screen.getByText('List view'))
    expect(document.querySelectorAll('.lane')).toHaveLength(8)
    fireEvent.click(screen.getByText('Diagram view'))
    expect(document.querySelectorAll('path.delegation')).toHaveLength(8)
  })

  test('a draft opens its gate once the blocking opt-outs are confirmed', () => {
    saveSelection({ ...DEFAULT_SELECTION, privacy: 'no-training' })
    render(<App />)
    fireEvent.click(screen.getByText('Export'))
    expect(screen.getByRole('img', { name: /Export gate closed/ })).toBeTruthy()
    const prerequisite = screen.getAllByText(/Turn training off in the provider's account settings first/)[0]
    const confirm = screen.getAllByRole('button', { name: /^I already disabled training for / })[0]
    expect(prerequisite.compareDocumentPosition(confirm) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    for (const label of ['Claude Pro', 'ChatGPT Plus', 'Google AI Pro']) {
      const remedy = screen.queryAllByText('I already disabled training for ' + label)[0]
      if (remedy) fireEvent.click(remedy)
    }
    expect(loadSelection()?.trainingOptOutIds.length).toBeGreaterThan(1)
    expect(screen.getByRole('img', { name: /Export gate open/ })).toBeTruthy()
  })

  test('custom models are named as declared by the user', () => {
    const id = 'acme/private-model'
    saveSelection({
      ...DEFAULT_SELECTION,
      privacy: 'no-training',
      accessIds: [],
      customModels: [{ ...custom(), id, trainsOnData: 'opt-out' }],
    })
    render(<App />)
    fireEvent.click(screen.getByText('Export'))
    expect(screen.getAllByRole('button', { name: `I already disabled training for ${id} (custom model)` }).length).toBeGreaterThan(0)
  })

  test('the automatic gauge counts assigned routes only', () => {
    saveSelection({ ...DEFAULT_SELECTION, accessIds: [] })
    render(<App />)
    expect(screen.getByText('No assigned routes').parentElement?.textContent).toMatch(/^0\/0/)
  })

  test('the matrix drops the controls that only act on the map', () => {
    renderExample()
    fireEvent.click(screen.getByText('Review Matrix'))
    expect(screen.queryByText('Show fallbacks')).toBeNull()
    expect(screen.queryByText(/Select a basin to inspect/)).toBeNull()
  })

  test('category tabs narrow Start without losing selections', () => {
    render(<App />)
    fireEvent.click(screen.getByRole('checkbox', { name: 'Claude Pro' }))
    fireEvent.click(screen.getByRole('button', { name: 'Local models' }))
    expect(screen.queryByRole('checkbox', { name: 'Claude Pro' })).toBeNull()
    expect(screen.getByText('5 models · 1 family')).toBeTruthy()
    expect(document.querySelector<HTMLElement>('.wordmark')?.dataset.families).toBe('anthropic')
  })
})

describe('table geometry', () => {
  test('roles keep their place whatever the plan assigns', () => {
    const size = { width: 1100, lane: 80, fallbacks: true }
    const a = layoutMap(size, () => 'low')
    const b = layoutMap(size, () => 'max')
    expect(b.boxes).toEqual(a.boxes)
    expect(b.gates).toEqual(a.gates)
  })

  test('every canonical node and edge has a place, and a run drains the other lanes', () => {
    const plan = optimize(failover)
    const map = layoutMap({ width: 1100, lane: 80, fallbacks: true }, () => 'medium')
    const graph = layoutGraph(plan)
    for (const n of graph.nodes) expect(map.boxes[n.id], n.id).toBeTruthy()
    for (const e of graph.edges) expect(map.edges[e.id]?.length, e.id).toBeGreaterThan(1)
    expect(Object.keys(map.gates)).toHaveLength(TABLE_ORDER.length)
    const run = simulate(plan, SAMPLE_TASKS[0].text, { primaryUnavailable: true })
    const wet = pourMap(map, plan, run, run.steps.length - 1).map((i) => i.id)
    expect(wet).toContain('fallback:complex')
    expect(wet).toContain('fallback-review:complex')
    expect(wet).not.toContain('role:complex')
    expect(wet.some((id) => id.endsWith(':research'))).toBe(false)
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
    const relief = document.querySelector<HTMLElement>('.sheet .relief')!
    expect(relief.dataset.renderer).toBe('svg')
    expect(relief.getAttribute('aria-hidden')).toBe('true')
    expect(relief.querySelectorAll('.relief-bed path').length).toBeGreaterThan(24)
    expect(document.querySelectorAll('path.review')).toHaveLength(8)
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
