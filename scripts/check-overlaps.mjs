/**
 * Opens the built site in headless Chrome and measures every line of text.
 *   npm run build && node scripts/check-overlaps.mjs [screenshot directory]
 *   node scripts/check-overlaps.mjs /tmp/shots 'simulation'   (only the views that match)
 * Fails on crossed review canals, text collisions, horizontal overflow, console
 * errors, or any request that leaves the page's origin. CHROME overrides the browser path.
 */
import { ACCESSES } from '../src/catalog/index.ts'
import { reviewCrossings } from './review-crossings.ts'
import { spawn } from 'node:child_process'
import { createReadStream, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { extname, join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '../dist')
const shots = process.argv[2]
const only = process.argv[3]
if (shots) mkdirSync(shots, { recursive: true })
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.woff': 'font/woff', '.svg': 'image/svg+xml' }
/** A blank same-origin page to reset storage from. Its empty icon keeps Chrome from asking for one. */
const RESET = '/__reset.html'
const server = createServer((request, response) => {
  const { pathname } = new URL(request.url, 'http://x')
  if (pathname === RESET) return response.writeHead(200, { 'Content-Type': TYPES['.html'] }).end('<!doctype html><link rel="icon" href="data:,">')
  if (pathname === '/favicon.ico') return response.writeHead(204).end()
  const path = join(root, decodeURI(pathname))
  const file = path.endsWith('/') ? path + 'index.html' : path
  if (!file.startsWith(root) || !existsSync(file)) return response.writeHead(404).end()
  response.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' })
  createReadStream(file).pipe(response)
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))
const origin = `http://127.0.0.1:${server.address().port}`

/** Headless Chrome on macOS can exit by itself, with code 0, some 30 seconds after it starts, even idle. Replace it before. */
const LIFETIME = 20000
const TIMEOUT = 15000
const wait = (ms) => new Promise((done) => setTimeout(done, ms))
const within = (promise, what) => {
  let timer
  return Promise.race([promise, new Promise((_, fail) => (timer = setTimeout(() => fail(new Error(`${what} timed out`)), TIMEOUT)))]).finally(() => clearTimeout(timer))
}
let problems = []
async function openBrowser() {
  const born = Date.now()
  const profile = mkdtempSync(join(tmpdir(), 'sluice-chrome-'))
  const chrome = spawn(
    process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    ['--headless=new', '--enable-unsafe-swiftshader', ...(process.platform === 'darwin' ? ['--use-angle=metal'] : []), '--hide-scrollbars', '--no-first-run', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'],
    { stdio: ['ignore', 'ignore', 'pipe'] },
  )
  let log = ''
  chrome.stderr.on('data', (chunk) => (log += chunk))
  const gone = new Promise((done) => chrome.once('exit', (code, signal) => done(signal ?? `code ${code}`)).once('error', done))
  const waiting = new Map()
  let closed = false
  const exited = async () => {
    const reason = await Promise.race([gone, wait(1000).then(() => 'connection lost')])
    return new Error(`Chrome exited: ${reason}${process.env.DEBUG ? '\n' + log.slice(-2000) : ''}`)
  }
  const fail = async () => {
    closed = true
    const error = await exited()
    for (const { reject } of waiting.values()) reject(error)
    waiting.clear()
  }
  gone.then(fail)
  let socket
  const close = async () => {
    socket?.close()
    chrome.kill()
    const forced = setTimeout(() => chrome.kill('SIGKILL'), 3000)
    await gone
    clearTimeout(forced)
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
  try {
    const port = await within(
      new Promise((done, reject) => {
        gone.then(() => reject(new Error('Chrome did not start')))
        chrome.stderr.on('data', () => {
          const match = log.match(/DevTools listening on ws:\/\/[^:]+:(\d+)/)
          if (match) done(match[1])
        })
      }),
      'Chrome start',
    )
    const target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === 'page')
    socket = new WebSocket(target.webSocketDebuggerUrl)
    await within(new Promise((done) => socket.addEventListener('open', done)), 'DevTools connection')
    socket.addEventListener('close', fail)
    socket.addEventListener('message', ({ data }) => {
      const message = JSON.parse(data)
      if (message.id) {
        waiting.get(message.id)?.resolve(message)
        return waiting.delete(message.id)
      }
      const { method, params } = message
      if (method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(params.type)) problems.push('console: ' + params.args.map((a) => a.value ?? a.description).join(' '))
      if (method === 'Runtime.exceptionThrown') problems.push('exception: ' + params.exceptionDetails.text)
      if (method === 'Log.entryAdded' && params.entry.level === 'error') problems.push('log: ' + params.entry.text)
      if (method === 'Network.requestWillBeSent' && !/^(data|blob|about):/.test(params.request.url) && !params.request.url.startsWith(origin)) problems.push('request: ' + params.request.url)
    })
    let id = 0
    const send = (method, params = {}) =>
      within(
        new Promise((resolve, reject) => {
          if (closed) return void exited().then(reject)
          waiting.set(++id, { resolve, reject })
          socket.send(JSON.stringify({ id, method, params }))
        }),
        method,
      )
    const js = async (expression) => {
      const { result } = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text)
      return result.result.value
    }
    for (const domain of ['Page', 'Runtime', 'Log', 'Network']) await send(domain + '.enable')
    return { send, js, close, born }
  } catch (error) {
    await close()
    throw error
  }
}

/** Runs in the page. */
function measure() {
  const name = (el) => el.closest('[data-caption]')?.dataset.caption ?? (el.closest('button,label,h1,h2,h3,p,small')?.textContent ?? el.textContent).trim().slice(0, 32)
  const table = document.querySelector('.table')
  const lines = []
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const el = node.parentElement
    // A closed <details> hides its bare text, but still counts as visible itself.
    if (!node.data.trim() || el.matches('details:not([open])') || el.closest('option,select,script,style,.relief') || !el.checkVisibility({ visibilityProperty: true })) continue
    const inside = !!table?.contains(el)
    // The table is measured whole, scrolled or not. Everything else, as the user sees it.
    let clip = { left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity }
    for (let up = el; up && up !== document.body && !(inside && up === table); up = up.parentElement) {
      if (getComputedStyle(up).overflow === 'visible') continue
      const box = up.getBoundingClientRect()
      clip = { left: Math.max(clip.left, box.left), top: Math.max(clip.top, box.top), right: Math.min(clip.right, box.right), bottom: Math.min(clip.bottom, box.bottom) }
    }
    // The opaque title of a panel stays in place, and its content scrolls under it.
    const head = el.closest('.popover,dialog')?.querySelector(':scope > .row')
    if (head && !head.contains(el)) clip.top = Math.max(clip.top, head.getBoundingClientRect().bottom)
    const range = document.createRange()
    range.selectNodeContents(node)
    const layer = el.closest('.popover,.inspector,dialog,output,header nav') ?? document.body
    for (const r of range.getClientRects()) {
      const box = { left: Math.max(r.left, clip.left), top: Math.max(r.top, clip.top) + 2, right: Math.min(r.right, clip.right), bottom: Math.min(r.bottom, clip.bottom) - 2 }
      if (box.right - box.left > 2 && box.bottom - box.top > 3) lines.push({ ...box, node, el, layer, inside })
    }
  }
  const text = new Set()
  const canal = new Set()
  const overflow = new Set()
  const hit = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom && b.top < a.bottom
  lines.forEach((a, i) => {
    for (const b of lines.slice(i + 1)) if (a.node !== b.node && a.layer === b.layer && a.inside === b.inside && hit(a, b)) text.add(`${name(a.el)} ~ ${name(b.el)}`)
    if (a.left < -1 || a.right > innerWidth + 1) overflow.add('text ' + name(a.el))
  })
  for (const el of document.querySelectorAll('html,body,#root,header,.strip,.stage,.viewport,.start-scroll,.studio,.popover,.inspector,.simulator,.simulator *,.strip button')) {
    if (el.checkVisibility() && el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).display !== 'inline') overflow.add(`${el.className || el.tagName} ${el.scrollWidth}>${el.clientWidth}`)
  }
  // A squeezed control lets its label run over its own drawing.
  for (const el of document.querySelectorAll('button')) {
    if (!el.checkVisibility() || el.closest('.table')) continue
    const box = el.getBoundingClientRect()
    for (const l of lines) if (el.contains(l.el) && (l.left < box.left - 1 || l.right > box.right + 1)) overflow.add('label out of its button ' + name(l.el))
    for (const mark of el.querySelectorAll('i,svg')) {
      const style = getComputedStyle(mark)
      if (mark.checkVisibility() && style.flexShrink !== '0' && mark.scrollWidth > mark.clientWidth + 1) overflow.add('squeezed control ' + name(el))
    }
  }
  const reviews = {}
  let canals = 0
  if (table?.checkVisibility()) {
    const box = table.getBoundingClientRect()
    const own = lines.filter((l) => l.inside)
    const near = (l, x, y, r) => x > l.left - r && x < l.right + r && y > l.top - r && y < l.bottom + r
    for (const path of table.querySelectorAll('svg > path')) {
      if (path.closest('button')) continue
      canals++
      if (path.matches('.review,.fallback-review')) {
        // svgPath uses only M and L, with the same vertices as the relief.
        const id = path.dataset.edge
        const points = path.getAttribute('d').split(/[ML] /).slice(1).map((pair) => pair.trim().split(' ').map(Number))
        if (!id || reviews[id] || points.length < 2 || points.some((p) => p.length !== 2 || !p.every(Number.isFinite))) throw Error('Invalid review path ' + id)
        reviews[id] = points
      }
      const r = (path.classList.contains('fallback') ? 4.6 : 6.5) + 2
      for (let at = 0, length = path.getTotalLength(); at <= length; at += 3) {
        const p = path.getPointAtLength(at)
        for (const l of own) if (near(l, p.x + box.left, p.y + box.top, r)) canal.add(`${name(l.el)} × ${path.classList[0]}`)
      }
    }
    for (const el of table.querySelectorAll('.ring,.gate')) {
      const b = el.getBoundingClientRect()
      for (const l of own) if (hit(l, b)) canal.add(`${name(l.el)} × ${el.className} of ${name(el)}`)
    }
    // Every caption line must also stay on the table.
    for (const l of own) if (l.bottom > box.bottom || l.left < box.left + 2 || l.right > box.right - 2) overflow.add('table edge ' + name(l.el))
  }
  const viewport = document.querySelector('.viewport')
  return {
    reviewers: table?.querySelectorAll('.node.reviewer').length ?? 0,
    reviews,
    lines: lines.length,
    canals,
    text: [...text],
    canal: [...canal],
    overflow: [...overflow],
    font: document.fonts.check('600 16px "Mona Sans Variable"'),
    table: table?.checkVisibility() ? `${table.className} ${table.offsetWidth}x${table.offsetHeight}/${viewport.clientHeight}` : '',
  }
}

const base = {
  v: 1, goal: 'all-round', accessIds: ['claude-pro', 'chatgpt-plus', 'google-ai-pro'], trainingOptOutIds: [], customModels: [], harness: 'claude-code',
  budget: 'balanced', pinnedRoutes: {}, localContextTokens: 65536, maxConcurrentAgents: 3,
}
const rated = (n) => ({ reasoning: n, coding: n, agentic: n, design: n, writing: n, research: n, speed: n })
const long = (family, n) => ({ id: `acme-corporation/${family}-super-long-custom-model-identifier-with-eighty-characters:v${n}`.slice(0, 80), family, kind: 'api', contextTokens: 200000, capabilities: rated(5), trainsOnData: 'unknown' })
const LONG = { ...base, harness: 't3-code', budget: 'performance', accessIds: ['claude-pro', 'local-muse-glimmer'], customModels: [long('other', 1), long('qwen', 2)] }
// Seven alternating groups, with 80-character names on both sides of the review.
const SEVEN = {
  ...LONG,
  accessIds: [],
  pinnedRoutes: Object.fromEntries(['design', 'coding', 'complex', 'architecture', 'writing', 'research', 'mechanical'].map((role, i) => {
    const key = 'custom:' + LONG.customModels[i % 2].id
    return [role, key + '/' + key]
  })),
}
const MANY = { ...base, harness: 't3-code', budget: 'performance', accessIds: ['claude-pro', 'chatgpt-plus', 'google-ai-pro', 'mistral-api', 'deepseek-api', 'local-muse-glimmer', 'local-qwen4'], pinnedRoutes: { writing: 'mistral-api/mistral-large-4-0', mechanical: 'deepseek-api/deepseek-flash', research: 'google-ai-pro/gemini-4-carbon' } }
const OUTAGE = { ...base, harness: 't3-code', accessIds: ['claude-max', 'local-muse-glimmer'] }
/** A context this short leaves roles without a model. */
const DRAFT = { ...base, harness: 'opencode', accessIds: ['local-qwen4'], localContextTokens: 32768 }
/** One family reviews its own work, with a warning. */
const SINGLE = { ...base, accessIds: ['claude-pro'] }
const EMPTY = { ...base, accessIds: [] }
/** A local model that follows the local context length, and one that keeps its own. */
const LOCAL = { ...base, harness: 'opencode', budget: 'free-only', accessIds: ['claude-pro', 'local-qwen4'], customModels: [{ id: 'my/local-model', family: 'other', kind: 'local', contextTokens: 40000, capabilities: rated(3), trainsOnData: 'unknown' }] }
/** The longest lists that the catalog can produce. */
const ALL = { ...base, accessIds: ACCESSES.map((a) => a.id) }
/** Gateways only: many families, long names and shared quotas. */
const GATEWAYS = { ...base, harness: 'opencode', budget: 'performance', accessIds: ['openrouter', 'vercel-gateway', 'vercel-pass-plus', 'kilo-expert', 'opencode-go-plus', 'amp-megawatt-100'] }

const press = (label) => `(()=>{const all=[...document.querySelectorAll('button')].filter(b=>b.checkVisibility());const b=all.find(b=>(b.getAttribute('aria-label')??b.textContent).trim()===${JSON.stringify(label)})??all.find(b=>(b.getAttribute('aria-label')??b.textContent).trim().startsWith(${JSON.stringify(label)}));if(!b)throw Error('No button '+${JSON.stringify(label)});b.click()})()`
const click = (selector) => `document.querySelector(${JSON.stringify(selector)}).click()`
const type = (selector, text) => `(()=>{
  const input = document.querySelector(${JSON.stringify(selector)})
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(text)})
  input.dispatchEvent(new Event('input', { bubbles: true }))
})()`
const everyProvider = [press('More providers'), `document.querySelector('.more').scrollIntoView({ block: 'center' })`]
const openGroups = `document.querySelectorAll('aside details').forEach((d) => (d.open = true))`
const customForm = [click('#chip-stack'), `(()=>{
  const form = document.querySelector('aside form')
  form.closest('details').open = true
  form.scrollIntoView({ block: 'center' })
})()`]
const customDetails = [...customForm, `(()=>{
  const details = document.querySelector('aside form details')
  details.open = true
  details.scrollIntoView({ block: 'start' })
})()`]
const gate = (role) => press(`Close ${role} gate`)
const steps = (n) => [press('Pause'), ...Array.from({ length: n }, () => press('Step'))]
const checkGauges = (rows) => `(()=>{
  const buttons = [...document.querySelectorAll('.gauges button')]
  const tops = new Set(buttons.map(b=>b.offsetTop))
  if (buttons.length !== 5 || tops.size !== ${rows}) throw Error('Expected five gauges on ${rows} row(s), got '+tops.size)
  if (buttons.some(b=>b.offsetHeight < 44 || b.scrollWidth > b.clientWidth + 1)) throw Error('Gauge too small or overflowing')
  if (${rows} === 1 && buttons.some(b=>b.offsetHeight !== 44)) throw Error('Expected compact 44px gauges')
  if (!buttons.slice(0,4).every(b=>b.querySelector('b').textContent.includes('/'))) throw Error('Missing denominator')
})()`
const jumpToReviews = `(()=>{
  const button = document.querySelector('footer .review-jump')
  const count = document.querySelectorAll('.table .node.reviewer').length
  if (count !== 5 || !button?.textContent.includes(count+' review basins')) throw Error('Expected a shortcut to all five review basins')
  button.click()
})()`
const checkJump = `(()=>{
  const reviewers = [...document.querySelectorAll('.table .node.reviewer')]
  if (document.activeElement !== reviewers[0]) throw Error('Focus missed the first review basin')
  const viewport = document.querySelector('.viewport').getBoundingClientRect()
  const targets = document.querySelector('.table.tall') ? reviewers.slice(0, 1) : reviewers
  for (const basin of targets) {
    for (const el of [basin, basin.querySelector('.ring')]) {
      const box = el.getBoundingClientRect()
      if (box.top < viewport.top - 1 || box.bottom > viewport.bottom + 1) throw Error('Clipped review target '+box.top+'–'+box.bottom+' in '+viewport.top+'–'+viewport.bottom)
    }
  }
  if (document.querySelector('footer .review-jump') || !document.querySelector('footer .hint')) throw Error('Shortcut still showing')
})()`
const START = null
const owned = (...labels) => labels.map((label) => click(`[aria-label="${label}"]`))
const cases = [
  ['1440x900', 'start-day', START, []],
  ['1440x900', 'start-uv', START, [], 'uv'],
  ['1440x900', 'start-owned', START, owned('ChatGPT Plus', 'Claude Pro', 'GitHub Copilot Pro+')],
  ['1440x900', 'start-local', START, [press('Local only')]],
  ['1440x900', 'workspace-day', base, [`(()=>{
    if (document.querySelector('footer .review-jump') || !document.querySelector('footer .hint')) throw Error('Expected the hint when reviews fit')
  })()`]],
  ['1440x900', 'workspace-uv', base, [], 'uv'],
  ['1440x900', 'workspace-no-backups', base, [press('Backups')]],
  ['1440x900', 'inspector', base, [click('[id="role:complex"]')]],
  ['1440x900', 'review-inspector', base, [click('[id="rev:openai"]')]],
  ['1440x900', 'simulation-inspector', { ...base, harness: 't3-code' }, [gate('Complex coding'), ...steps(3), click('[id="role:complex"]')]],
  ['1440x900', 'simulation-uv', { ...base, harness: 't3-code' }, [gate('Writing'), ...steps(3)], 'uv'],
  ['1440x900', 'simulation-direct', base, [press('Simulate a task'), `(()=>{const s=document.querySelector('[aria-label="Sample task"]');s.value=[...s.options].at(-1).value;s.dispatchEvent(new Event('change',{bubbles:true}))})()`, press('Simulate'), ...steps(2)]],
  ['1440x900', 'simulation-direct-blocked', { ...base, harness: 'opencode', accessIds: ['opencode-free'] }, [gate('Direct work')]],
  ['1440x900', 'simulation-direct-fallback', { ...base, harness: 't3-code' }, [gate('Direct work'), ...steps(3)]],
  ...['preset', 'goal', 'harness', 'stack'].map((p) => ['1440x900', 'panel-' + p, base, [click('#chip-' + p)]]),
  ['1440x900', 'matrix', base, [press('Reviews')]],
  ['1440x900', 'matrix-uv', base, [press('Reviews')], 'uv'],
  ['1440x900', 'matrix-next', base, [press('Reviews'), click('.matrix .alternate')]],
  ['1024x768', 'matrix', base, [press('Reviews')]],
  ['390x844', 'matrix-long', LONG, [press('Reviews')], 'uv'],
  ['390x844', 'matrix-blocked', { ...base, accessIds: ['local-qwen4', 'openai-api'], budget: 'free-only' }, [press('Reviews')]],
  ['1440x900', 'export-ready', base, [press('Export')]],
  ['1440x900', 'export-draft', DRAFT, [press('Export')]],
  ['1440x900', 'export-single', SINGLE, [press('Export')]],
  ['1440x900', 'matrix-single', SINGLE, [press('Reviews')]],
  ['1440x900', 'start-single', SINGLE, [press('Start')]],
  ['1440x900', 'long-names', LONG, []],
  ['1440x900', 'long-names-simulation', LONG, [gate('Complex coding'), ...steps(3)]],
  ['1440x900', 'many-families', MANY, []],
  ['1440x900', 'outage-backup', OUTAGE, []],
  ['1440x900', 'outage-backup-inspector', OUTAGE, [click('[id="role:complex"]')]],
  ['1440x900', 'empty', EMPTY, []],
  ['1280x800', 'start', START, []],
  ['1280x800', 'workspace', base, []],
  ['1280x800', 'inspector-overlay', base, [click('[id="role:research"]')]],
  ['1280x800', 'panel-stack', base, [click('#chip-stack')]],
  ['1280x800', 'simulation', base, [gate('Research'), ...steps(3)]],
  ['1280x800', 'long-names', LONG, []],
  ['1024x768', 'start', START, []],
  ['1024x768', 'start-local', START, [press('Local only')]],
  ['768x1024', 'start-owned', START, owned('Claude Pro', 'ChatGPT Plus')],
  ['1024x768', 'workspace', base, []],
  ['1024x768', 'review-jump', base, [jumpToReviews, checkJump]],
  ['844x390', 'review-jump-short', base, [press('Simulate a task'), jumpToReviews, checkJump]],
  ['844x320', 'review-jump-tall-caption', base, [press('Simulate a task'), jumpToReviews, `(()=>{
    const first = document.querySelector('.table .node.reviewer')
    const viewport = document.querySelector('.viewport').getBoundingClientRect()
    if (document.activeElement !== first || Math.abs(first.getBoundingClientRect().top - viewport.top) > 1) throw Error('Missed the start of the caption')
    if (document.querySelector('footer .review-jump')) throw Error('Redundant jump when the caption alone exceeds the viewport')
  })()`]],
  ['320x700', 'gauges-small', base, [checkGauges(2)]],
  ['360x800', 'gauges-small', base, [checkGauges(2)]],
  ['390x844', 'gauges-compact', base, [checkGauges(1)]],
  ['390x844', 'gauges-blocked', EMPTY, [checkGauges(1), `(()=>{
    const warning = document.querySelector('.gauges .warning')
    if (!warning.innerText.includes('Blocks') || !warning.ariaLabel.includes('blocks deployment')) throw Error('Missing deployment block')
  })()`]],
  ['390x844', 'gauges-large-text', base, [`document.documentElement.style.fontSize = '21px'`, checkGauges(2)]],
  ['390x844', 'gauges-long', base, [`document.querySelector('.gauges b').firstChild.data = '123456789'`, checkGauges(2)]],
  ['1024x768', 'outage-backup', OUTAGE, []],
  ['1024x768', 'long-names', LONG, []],
  ['1024x768', 'many-families', MANY, []],
  ['1024x768', 'simulation', base, [gate('Design & UI'), ...steps(3)]],
  ['1024x768', 'export-draft', DRAFT, [press('Export')]],
  ['960x700', 'workspace', base, []],
  ['960x1100', 'seven-long-names', SEVEN, []],
  ['834x1112', 'workspace', base, []],
  ...['390x844', '360x800'].flatMap((size) => [
    [size, 'start', START, []],
    [size, 'start-owned', START, owned('Claude Pro', 'Anthropic API')],
    [size, 'start-uv', START, [], 'uv'],
    [size, 'workspace', base, []],
    [size, 'workspace-uv', base, [], 'uv'],
    [size, 'inspector', base, [click('[id="role:coding"]')]],
    [size, 'simulation', { ...base, harness: 't3-code' }, [gate('Complex coding'), ...steps(3)]],
    [size, 'simulation-direct', { ...base, harness: 't3-code' }, [gate('Direct work'), ...steps(3)]],
    [size, 'long-names', LONG, []],
    [size, 'outage-backup', OUTAGE, []],
    [size, 'many-families', MANY, []],
    [size, 'matrix', base, [press('Reviews')]],
    [size, 'export-ready', base, [press('Export')]],
    [size, 'export-draft', DRAFT, [press('Export')]],
    [size, 'export-single', SINGLE, [press('Export')]],
    [size, 'matrix-single', SINGLE, [press('Reviews')]],
    [size, 'start-single', SINGLE, [press('Start')]],
  ]),
]

for (const size of ['1440x900', '1024x768', '768x1024', '390x844', '360x800', '320x700']) {
  cases.push(
    [size, 'start-every-provider', START, everyProvider],
    [size, 'start-search', START, [type('.search input', 'claude')]],
    [size, 'start-whole-catalog', ALL, [press('Start'), ...everyProvider]],
    [size, 'panel-stack-every-provider', base, [click('#chip-stack'), ...everyProvider]],
    [size, 'panel-stack-open', ALL, [click('#chip-stack'), openGroups]],
    [size, 'panel-stack-custom', base, customForm],
    [size, 'panel-stack-custom-details', base, customDetails],
    [size, 'panel-limits', base, [click('#chip-limits')]],
    [size, 'panel-limits-local', LOCAL, [click('#chip-limits')]],
    [size, 'panel-limits-every-note', ALL, [click('#chip-limits'), `document.querySelector('#opt-outs label:nth-last-of-type(5)').scrollIntoView()`]],
    [size, 'whole-catalog', ALL, []],
    [size, 'whole-catalog-inspector', ALL, [click('[id="role:coding"]')]],
    [size, 'whole-catalog-export', ALL, [press('Export')]],
    [size, 'gateways', GATEWAYS, []],
    [size, 'gateways-inspector', GATEWAYS, [click('[id="role:complex"]')]],
    [size, 'matrix-gateways', GATEWAYS, [press('Reviews')]],
    [size, 'sources', base, [press('Catalog ·'), `document.querySelectorAll('dialog details').forEach((d) => (d.open = true))`]],
  )
}

const selected = cases.filter(([size, label]) => !only || `${size}-${label}`.match(only))
async function check({ send, js }, [size, label, selection, actions, light]) {
  const [width, height] = size.split('x').map(Number)
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 700 })
  await send('Page.navigate', { url: origin + RESET })
  await wait(80)
  await js(`localStorage.clear();${selection ? `localStorage.setItem('sluice:selection:v1',${JSON.stringify(JSON.stringify(selection))})` : ''}`)
  problems = []
  await send('Page.navigate', { url: `${origin}/${light ? '?light=' + light : ''}` })
  await wait(500)
  await js('document.fonts.ready.then(()=>1)')
  const matrix = label.startsWith('matrix')
  const switchPosition = 'JSON.stringify(document.querySelector(".segments").getBoundingClientRect())'
  const before = matrix && await js(switchPosition)
  for (const action of actions) {
    await js(action)
    await wait(60)
  }
  await wait(shots ? 1000 : 350)
  if (matrix) {
    if (before !== await js(switchPosition)) problems.push('Routes/Reviews moved')
    if (!await js('document.querySelector(".matrix .relief[data-renderer]")?.checkVisibility()')) problems.push('Missing review relief')
  }
  const result = await js(`(${measure})()`)
  if (shots) writeFileSync(join(shots, `${size}-${label}.png`), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'))
  if (selection === SEVEN && result.reviewers !== 7) problems.push('Expected seven reviewer basins')
  return result
}

let failed = 0
let browser
try {
  for (const view of selected) {
    const title = `${view[0].padEnd(9)} ${view[1].padEnd(27)}`
    try {
      if (browser && Date.now() - browser.born > LIFETIME) {
        await browser?.close()
        browser = undefined
      }
      browser ??= await openBrowser()
      const result = await check(browser, view)
      const crossings = reviewCrossings(result.reviews)
      const issues = [...crossings.map((t) => `crossing: ${t}`), ...result.text.map((t) => 'text: ' + t), ...result.canal.map((t) => 'canal: ' + t), ...result.overflow.map((t) => 'overflow: ' + t), ...problems]
      if (!result.font) issues.push('Mona Sans did not load')
      failed += issues.length ? 1 : 0
      console.log(
        `${issues.length ? 'FAIL' : 'ok  '} ${title} lines ${String(result.lines).padStart(3)} · canals ${String(result.canals).padStart(2)} · crossings ${crossings.length} · text ${result.text.length} · canal ${result.canal.length} · overflow ${result.overflow.length} · console/network ${problems.length} ${result.table}`,
      )
      for (const issue of issues.slice(0, 12)) console.log('       ' + issue)
    } catch (error) {
      // A view that could not be measured is a failure, and the next one gets a new browser.
      failed++
      console.log(`FAIL ${title} ${error.message}`)
      await browser?.close()
      browser = undefined
    }
  }
} finally {
  await browser?.close()
  server.close()
}
if (!selected.length) console.log('No view matches')
console.log(failed ? `${failed} of ${selected.length} view(s) failed` : `${selected.length}/${selected.length} views passed`)
process.exitCode = failed || !selected.length ? 1 : 0
