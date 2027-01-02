import type { AccessSpec, DispatchRule, HarnessId, HarnessSpec, ToolId } from '../types.ts'

/** What a user must have ready, on a plan and when the same tool bills per use. */
interface Ready {
  plan: string
  api?: string
}

interface Host {
  via: string
  effortOption?: string
  ready: Ready
  /**
   * One prompt from a shell, without an interface. `<model>` and `<effort>` stand for the values, and `<brief>`
   * for a file: the shell would run any `$(…)` or backtick typed between double quotes, but not what `cat` prints.
   */
  command?: string
  /** What its documentation adds to that command so that it can edit files without asking. */
  unattended?: string
}

interface Tool extends Host {
  command: string
  /** Harness whose own sessions and subagents are this tool. */
  native?: Host & { harness: HarnessId }
  /** Provider instance in T3 Code. Absent when T3 Code cannot choose the model there. */
  t3?: Host & { instance: string }
}

/** Command-line agents a harness with a shell can call. */
const TOOLS: Record<ToolId, Tool> = {
  claude: {
    via: 'Claude Code CLI',
    command: 'claude -p --model <model> --effort <effort> "$(cat <brief>)"',
    unattended: '--permission-mode acceptEdits',
    effortOption: 'effort',
    ready: {
      plan: 'Claude Code installed and signed in (`claude -p`).',
      api: 'Claude Code installed and configured for API billing, not a Claude plan (`claude -p`).',
    },
    native: {
      harness: 'claude-code',
      via: 'Claude Code subagent',
      effortOption: 'effort',
      ready: { plan: 'Claude Code signed in with this plan.', api: 'Claude Code configured for API billing.' },
    },
    t3: {
      instance: 'claudeAgent',
      via: 'T3 Code · Claude',
      effortOption: 'effort',
      ready: {
        plan: 'Claude enabled in T3 Code and signed in.',
        api: 'Claude instance in T3 Code configured for API billing, not a Claude plan.',
      },
    },
  },
  codex: {
    via: 'Codex CLI',
    command: 'codex exec -m <model> --effort <effort> "$(cat <brief>)"',
    unattended: '--sandbox workspace-write',
    effortOption: 'effort',
    ready: {
      plan: 'Codex CLI installed and signed in (`codex exec`).',
      api: 'Codex CLI installed and configured for API billing, not a ChatGPT plan (`codex exec`).',
    },
    t3: {
      instance: 'codex',
      via: 'T3 Code · Codex',
      effortOption: 'reasoningEffort',
      ready: {
        plan: 'Codex enabled in T3 Code and signed in.',
        api: 'Codex instance in T3 Code configured for API billing, not a ChatGPT plan.',
      },
    },
  },
  antigravity: {
    via: 'Antigravity CLI',
    command: 'agy --model <model> --effort <effort> -p "$(cat <brief>)"',
    unattended: '--mode accept-edits',
    effortOption: 'effort',
    ready: { plan: 'Antigravity CLI installed and signed in (`agy -p`). Test it once from a subprocess first.' },
    native: { harness: 'antigravity', via: 'Antigravity subagent', ready: { plan: 'Antigravity signed in with this plan.' } },
    t3: {
      instance: 'antigravity',
      via: 'T3 Code · Antigravity',
      effortOption: 'thought_level',
      ready: { plan: 'Antigravity enabled in T3 Code and signed in.' },
    },
  },
  // T3 Code exposes Copilot as a single "default" model, so a given model needs the CLI.
  copilot: {
    via: 'Copilot CLI',
    command: 'copilot --model <model> --reasoning-effort <effort> -p "$(cat <brief>)"',
    unattended: '--allow-all-tools',
    ready: { plan: 'GitHub Copilot CLI installed and signed in (`copilot -p`).' },
  },
  vibe: {
    via: 'Mistral Vibe CLI',
    command: 'vibe --model <model> --thinking <effort> -p "$(cat <brief>)"',
    unattended: '--approval-policy accept-edits',
    ready: { plan: 'Mistral Vibe CLI installed and signed in.' },
    t3: {
      instance: 'acpRegistry_mistral_vibe',
      via: 'T3 Code · Mistral Vibe',
      effortOption: 'thinking',
      ready: { plan: 'Mistral Vibe enabled in T3 Code and signed in.' },
    },
  },
  grok: {
    via: 'Grok Build CLI',
    command: 'grok -m <model> --effort <effort> -p "$(cat <brief>)"',
    unattended: '--always-approve',
    ready: { plan: 'Grok Build CLI installed and signed in with this subscription (`grok -p`).' },
  },
  kiro: {
    via: 'Kiro CLI',
    command: 'kiro-cli chat --no-interactive --model <model> --effort <effort> "$(cat <brief>)"',
    unattended: '--trust-all-tools',
    ready: { plan: 'Kiro CLI installed and signed in with this plan (`kiro-cli chat --no-interactive`).' },
  },
  commandcode: {
    via: 'Command Code CLI',
    command: 'cmd -p "$(cat <brief>)" -m <model> --effort <effort>',
    unattended: '--yolo',
    ready: { plan: 'Command Code CLI installed and signed in with this plan (`cmd -p`, or `cmdc -p` on Windows).' },
  },
  droid: {
    via: 'Droid CLI',
    command: 'droid exec -m <model> -r <effort> "$(cat <brief>)"',
    unattended: '--auto medium',
    ready: { plan: 'Factory Droid CLI installed and signed in with this plan (`droid exec`).' },
  },
  amp: {
    via: 'Amp CLI',
    command: 'amp --model <model> --effort <effort> -x "$(cat <brief>)"',
    ready: { plan: 'Amp CLI installed and signed in with this plan (`amp -x`).' },
  },
}

const rule = (
  dispatch: DispatchRule['dispatch'],
  { via, effortOption, ready, command, unattended }: Host,
  metered: boolean,
  extra: Partial<DispatchRule> = {},
): DispatchRule => ({
  dispatch,
  via,
  ...(effortOption ? { effortOption } : {}),
  ...(dispatch === 'external-cli' && command ? { command, ...(unattended ? { unattended } : {}) } : {}),
  requirement: (metered && ready.api) || ready.plan,
  ...extra,
})

/** Through the offer's own agent, or the one its plan signs in to. */
function throughTool({ reach, kind }: AccessSpec, harness: HarnessId): DispatchRule | undefined {
  const tool = reach.tool && TOOLS[reach.tool]
  if (!tool) return undefined
  const metered = kind === 'api'
  if (harness === 't3-code' && tool.t3) return rule('native', tool.t3, metered, { instance: tool.t3.instance })
  if (tool.native?.harness === harness) return rule('native', tool.native, metered)
  return rule('external-cli', tool, metered)
}

/** Through OpenCode, which connects to most providers, gateways and local servers. */
function throughOpenCode({ reach, kind }: AccessSpec, harness: HarnessId): DispatchRule | undefined {
  const { opencode } = reach
  if (!opencode) return undefined
  const ids = { modelPrefix: `${opencode.provider}/`, ...(opencode.aliases ? { modelAliases: opencode.aliases } : {}) }
  /** A plan that needs a key of its own says so in every harness: another key could bill or reach something else. */
  const host = (via: string, installed: string, connected: string, local: string): Host => ({
    via,
    effortOption: 'variant',
    ready: { plan: kind === 'local' ? local : opencode.connect ? `${installed} ${opencode.connect}`.trim() : connected },
  })
  if (harness === 'opencode') {
    return rule('native', host(opencode.via ?? 'OpenCode', '', 'Provider connected in OpenCode (`/connect`).', 'Ollama running with the model pulled.'), false, ids)
  }
  if (harness === 't3-code') {
    return rule(
      'native',
      host('T3 Code · OpenCode', 'OpenCode enabled in T3 Code.', 'OpenCode enabled in T3 Code, with this provider connected.', 'OpenCode enabled in T3 Code, and Ollama running with the model pulled.'),
      false,
      { instance: 'opencode', ...ids },
    )
  }
  return rule(
    'external-cli',
    {
      ...host('OpenCode CLI', 'OpenCode installed (`opencode run`).', 'OpenCode installed, with this provider connected (`opencode run`).', 'OpenCode installed and Ollama running with the model pulled.'),
      command: 'opencode run -m <model>#<effort> "$(cat <brief>)"',
      unattended: '--auto',
    },
    false,
    ids,
  )
}

/**
 * How a harness runs an access. Derived from what the offer declares, so a new offer
 * never needs an entry per harness. OpenCode runs what it can itself. The others prefer
 * the offer's own agent, and use OpenCode for the rest.
 */
export function reachThrough(harness: HarnessSpec, access: AccessSpec): DispatchRule {
  if (!harness.hasShell) return harness.fallbackDispatch
  const own = throughTool(access, harness.id)
  const open = throughOpenCode(access, harness.id)
  return (harness.id === 'opencode' ? (open ?? own) : (own ?? open)) ?? harness.fallbackDispatch
}

/** The provider's own agent, when a plan has one. */
export const toolName = ({ reach }: AccessSpec): string => (reach.tool ? TOOLS[reach.tool].via : '')
