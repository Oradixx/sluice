import { useEffect, useRef, useMemo, useState } from 'react'
import { Check, Copy, Download, FileText, Search, TriangleAlert } from 'lucide-react'
import { buildExportArtifacts, buildZip, getSetupPrompt } from './exporters'
import { HARNESS_BY_ID } from './catalog'
import { sortFamilies } from './hydraulic/dyes'
import { ExportGate } from './hydraulic/ExportGate'
import type { Light } from './hydraulic/lighting'
import type { Remedy } from './App'
import type { DiagnosticWarning, OrchestrationPlan } from './types'

function download(data: BlobPart, name: string) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([data]))
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 10000)
}
export function CopyButton({ value, label }: { value: string; label: string }) {
  const [state, set] = useState('')
  const timer = useRef<number | undefined>(undefined)
  const attempt = useRef(0)
  useEffect(
    () => () => {
      attempt.current++
      window.clearTimeout(timer.current)
    },
    [],
  )
  return (
    <button
      onClick={async () => {
        window.clearTimeout(timer.current)
        const current = ++attempt.current
        let feedback = 'Copied'
        try {
          await navigator.clipboard.writeText(value)
        } catch {
          feedback = 'Copy failed'
        }
        if (current !== attempt.current) return
        set(feedback)
        timer.current = window.setTimeout(() => set(''), 1500)
      }}
    >
      {state === 'Copied' ? <Check /> : <Copy />}
      {state || label}
    </button>
  )
}

/** Splits a line around each match, keeping its original case. */
function highlight(line: string, term: string): React.ReactNode {
  if (!term) return line
  const parts: React.ReactNode[] = []
  const lower = line.toLowerCase()
  let from = 0
  for (let at = lower.indexOf(term); at >= 0; at = lower.indexOf(term, from)) {
    parts.push(line.slice(from, at), <mark key={at}>{line.slice(at, at + term.length)}</mark>)
    from = at + term.length
  }
  return [...parts, line.slice(from)]
}
const countIn = (text: string, term: string) => (term ? text.toLowerCase().split(term).length - 1 : 0)

export function Studio({
  plan,
  light,
  remedies,
}: {
  plan: OrchestrationPlan
  light: Light
  remedies: (w: DiagnosticWarning) => Remedy[]
}) {
  const bundle = useMemo(() => buildExportArtifacts(plan), [plan]),
    h = HARNESS_BY_ID[plan.selection.harness]
  const [path, select] = useState(bundle.instructions.path),
    [query, search] = useState('')
  const code = useRef<HTMLPreElement>(null)
  const file = bundle.files.find((f) => f.path === path) ?? bundle.instructions
  const term = query.trim().toLowerCase()
  const matches = countIn(file.content, term)
  const families = sortFamilies(plan.assignments.map((a) => a.primary.family))
  const critical = plan.diagnostics.warnings.filter((w) => w.severity === 'critical')
  const agents = bundle.files.filter((f) => f.path.includes('/agents/'))
  const groups: [string, typeof bundle.files][] = [
    ['Bundle', bundle.files.filter((f) => !agents.includes(f))],
    ['Agents', agents],
  ]
  useEffect(() => {
    const pane = code.current
    const first = pane?.querySelector<HTMLElement>('mark')
    if (pane) pane.scrollTop = first ? Math.max(0, first.offsetTop - 60) : 0
  }, [term, file.path])
  function change(p: string) {
    select(p)
    search('')
  }
  return (
    <div className="studio">
      <div className="studio-head">
        <div>
          <h1>{bundle.deployable ? 'Your orchestration is ready.' : 'Draft orchestration'}</h1>
          <p>
            {bundle.files.length} files for {h.label}.{' '}
            {bundle.deployable
              ? 'The gate is open: nothing blocks deployment.'
              : 'The gate stays shut until the critical warnings are resolved.'}
          </p>
        </div>
        <button
          className={bundle.deployable ? 'primary' : 'draftDownload'}
          onClick={() => download(buildZip(bundle), bundle.zipName)}
        >
          <Download />
          Download {bundle.deployable ? '' : 'draft '}bundle (.zip)
        </button>
      </div>
      <ExportGate open={bundle.deployable} families={families} light={light} />
      {!bundle.deployable && (
        <section aria-label="Blocking warnings" className="alert blocking">
          <h3>
            <TriangleAlert />
            Resolve before deploying
          </h3>
          {critical.map((w, i) => {
            const actions = remedies(w)
            const chips = (optOut: boolean) => (
              <div className="chips remedies">
                {actions
                  .filter((r) => !!r.optOut === optOut)
                  .map((r) => (
                    <button key={r.label} onClick={r.run}>
                      {r.label}
                    </button>
                  ))}
              </div>
            )
            return (
              <div key={i}>
                <p>
                  <strong>{w.message}</strong> {w.remedy}
                </p>
                {actions.some((r) => r.optOut) && (
                  <>
                    <p>
                      May train on your data. Turn training off in the provider's account settings first, and confirm
                      here only after you have done it.
                    </p>
                    {chips(true)}
                  </>
                )}
                {chips(false)}
              </div>
            )
          })}
        </section>
      )}
      <div className="documents">
        <nav className="files" aria-label="Bundle files">
          {groups.map(
            ([title, files]) =>
              files.length > 0 && (
                <div key={title}>
                  <h3>{title}</h3>
                  {files.map((f) => {
                    const name = f.path.split('/').pop()
                    return (
                      <button key={f.path} aria-pressed={file.path === f.path} title={f.path} onClick={() => change(f.path)}>
                        <FileText />
                        <span>
                          {name}
                          {name !== f.path && <small>{f.path.slice(0, -name!.length)}</small>}
                        </span>
                      </button>
                    )
                  })}
                </div>
              ),
          )}
        </nav>
        <div className="code">
          <div className="filebar">
            <strong title={file.path}>{file.path.split('/').pop()}</strong>
            <div className="search">
              <Search />
              <input
                placeholder="Search in file"
                aria-label="Search in file"
                type="search"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
            </div>
            <span className="matches" role="status">{term && `${matches} match${matches === 1 ? '' : 'es'}`}</span>
            <CopyButton value={file.content} label="Copy" />
            <button onClick={() => download(file.content, file.path.split('/').pop()!)}>
              <Download />
              Download file
            </button>
          </div>
          <pre ref={code} tabIndex={0} aria-label={file.path}>
            {file.content.split('\n').map((line, i) => (
              <div key={i}>
                <span>{i + 1}</span>
                <code>{highlight(line, term)}</code>
              </div>
            ))}
          </pre>
        </div>
        <section className="install">
          <h2>Install in {h.label}</h2>
          <ol>
            <li>
              Unzip outside your project. Copy the <code>sluice-setup</code> folder into your project.
            </li>
            <li>
              Open {h.label} there and paste the setup prompt.
              <CopyButton value={getSetupPrompt(plan)} label="Copy setup prompt" />
            </li>
            <li>Review the diff, approve the changes and check the verification report.</li>
          </ol>
          {h.setupNotes.map((note) => (
            <p key={note}>{note}</p>
          ))}
        </section>
      </div>
    </div>
  )
}
