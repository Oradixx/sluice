import { useEffect, useRef, useMemo, useState } from 'react'
import { Check, Copy, Download, TriangleAlert } from 'lucide-react'
import { buildExportArtifacts, buildZip, getSetupPrompt } from './exporters'
import { HARNESS_BY_ID } from './catalog'
import type { OrchestrationPlan } from './types'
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
export function Studio({ plan }: { plan: OrchestrationPlan }) {
  const bundle = useMemo(() => buildExportArtifacts(plan), [plan]),
    h = HARNESS_BY_ID[plan.selection.harness]
  const [path, select] = useState(bundle.instructions.path),
    [query, search] = useState('')
  const file = bundle.files.find((f) => f.path === path) ?? bundle.instructions
  const lines = file.content
    .split('\n')
    .map((line, i) => ({ line, n: i + 1 }))
    .filter((l) => l.line.toLowerCase().includes(query.toLowerCase()))
  function change(p: string) {
    select(p)
    search('')
  }
  return (
    <div className="studio">
      <div className="row">
        <h1>
          {bundle.deployable
            ? 'Your orchestration is ready.'
            : 'Draft orchestration'}
        </h1>
        <button
          className={bundle.deployable ? 'primary' : 'draftDownload'}
          onClick={() => download(buildZip(bundle), bundle.zipName)}
        >
          <Download />
          Download {bundle.deployable ? '' : 'draft '}bundle (.zip)
        </button>
      </div>
      {!bundle.deployable && (
        <section aria-label="Blocking warnings" className="alert">
          <h3><TriangleAlert />Resolve before deploying</h3>
          {plan.diagnostics.warnings
            .filter((w) => w.severity === 'critical')
            .map((w, i) => (
              <p key={i}>
                <strong>{w.message}</strong> {w.remedy}
              </p>
            ))}
        </section>
      )}
      <div className="documents">
        <div>
          <div className="chips">
            {[
              bundle.instructions,
              bundle.skill,
              bundle.json,
              ...bundle.files.filter((f) => f.path.includes('/agents/')),
            ].map((f) => (
              <button key={f.path} aria-pressed={file === f} onClick={() => change(f.path)}>
                {f === bundle.json ? 'JSON / Harness' : f.path.split('/').pop()}
              </button>
            ))}
          </div>
          <div className="filebar">
            <select aria-label="File" value={file.path} onChange={(e) => change(e.target.value)}>
              {bundle.files.map((f) => (
                <option key={f.path}>{f.path}</option>
              ))}
            </select>
            <input
              placeholder="Search in file"
              aria-label="Search in file"
              type="search"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            <CopyButton value={file.content} label="Copy" />
            <button onClick={() => download(file.content, file.path.split('/').pop()!)}>
              <Download />
              Download file
            </button>
          </div>
          <pre key={file.path + query} tabIndex={0} aria-label={file.path}>
            {lines.length
              ? lines.map(({ n, line }) => (
                  <div key={n}>
                    <span>{n}</span>
                    {line}
                  </div>
                ))
              : 'No matching lines'}
          </pre>
        </div>
        <section>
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
