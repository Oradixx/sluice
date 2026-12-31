import type { DispatchRule, HarnessId, HarnessSpec } from '../types.ts'

type RuleInput = Omit<DispatchRule, 'dispatch'>
const native = (r: RuleInput): DispatchRule => ({ dispatch: 'native', ...r })
const cli = (r: RuleInput): DispatchRule => ({ dispatch: 'external-cli', ...r })
const manual = (requirement: string): DispatchRule => ({ dispatch: 'manual', via: 'Manual handoff', requirement })

const MANUAL = manual('Open the tool yourself, paste the delegation brief, and bring the result back.')

/** Command-line agents a harness with a shell can call. */
const CLAUDE_CLI = cli({ via: 'Claude Code CLI', effortOption: 'effort', requirement: 'Claude Code installed and signed in (`claude -p`).' })
const CODEX_CLI = cli({ via: 'Codex CLI', effortOption: 'model_reasoning_effort', requirement: 'Codex CLI installed and signed in (`codex exec`).' })
const CLAUDE_CLI_API = cli({ ...CLAUDE_CLI, requirement: 'Claude Code installed and configured for API billing, not a Claude plan (`claude -p`).' })
const CODEX_CLI_API = cli({ ...CODEX_CLI, requirement: 'Codex CLI installed and configured for API billing, not a ChatGPT plan (`codex exec`).' })
const ANTIGRAVITY_CLI = cli({ via: 'Antigravity CLI', effortOption: 'effort', requirement: 'Antigravity CLI installed and signed in (`agy -p`). Test it once from a subprocess first.' })
const COPILOT_CLI = cli({ via: 'Copilot CLI', requirement: 'GitHub Copilot CLI installed and signed in (`copilot -p`).' })
const VIBE_CLI = cli({ via: 'Mistral Vibe CLI', requirement: 'Mistral Vibe CLI installed and signed in.' })
const opencodeCli = (modelPrefix: string, requirement: string) =>
  cli({ via: 'OpenCode CLI', effortOption: 'variant', modelPrefix, requirement })

const OPENCODE_INSTALLED = 'OpenCode installed, with this provider connected (`opencode run`).'
const OLLAMA_READY = 'OpenCode installed and Ollama running with the model pulled.'

/** OpenCode's name for this model differs from the Mistral API ID. */
const OPENCODE_MISTRAL = { modelAliases: { 'mistral-large-4-0': 'mistral-large-4' } }

const CLI_DISPATCH: Record<string, DispatchRule> = {
  'claude-pro': CLAUDE_CLI,
  'claude-max': CLAUDE_CLI,
  'anthropic-api': CLAUDE_CLI_API,
  'chatgpt-plus': CODEX_CLI,
  'chatgpt-pro': CODEX_CLI,
  'openai-api': CODEX_CLI_API,
  'google-ai-pro': ANTIGRAVITY_CLI,
  'google-ai-ultra': ANTIGRAVITY_CLI,
  'antigravity-free': ANTIGRAVITY_CLI,
  'gemini-api': opencodeCli('google/', OPENCODE_INSTALLED),
  'gemini-api-free': opencodeCli('google/', OPENCODE_INSTALLED),
  'copilot-pro': COPILOT_CLI,
  'copilot-pro-plus': COPILOT_CLI,
  'copilot-max': COPILOT_CLI,
  'mistral-vibe-pro': VIBE_CLI,
  'mistral-api': { ...opencodeCli('mistral/', OPENCODE_INSTALLED), ...OPENCODE_MISTRAL },
  'deepseek-api': opencodeCli('deepseek/', OPENCODE_INSTALLED),
  'opencode-free': opencodeCli('opencode/', OPENCODE_INSTALLED),
  'local-muse-glimmer': opencodeCli('ollama/', OLLAMA_READY),
  'local-qwen4': opencodeCli('ollama/', OLLAMA_READY),
  'local-qwen3.8': opencodeCli('ollama/', OLLAMA_READY),
}

const t3 = (instance: string, via: string, effortOption: string | undefined, requirement: string, modelPrefix?: string) =>
  native({ via, instance, requirement, ...(effortOption ? { effortOption } : {}), ...(modelPrefix ? { modelPrefix } : {}) })

const t3OpenCode = (modelPrefix: string, requirement = 'OpenCode enabled in T3 Code, with this provider connected.') =>
  t3('opencode', 'T3 Code · OpenCode', 'variant', requirement, modelPrefix)
const T3_CLAUDE = t3('claudeAgent', 'T3 Code · Claude', 'effort', 'Claude enabled in T3 Code and signed in.')
const T3_CODEX = t3('codex', 'T3 Code · Codex', 'reasoningEffort', 'Codex enabled in T3 Code and signed in.')
const T3_CLAUDE_API = native({ ...T3_CLAUDE, requirement: 'Claude instance in T3 Code configured for API billing, not a Claude plan.' })
const T3_CODEX_API = native({ ...T3_CODEX, requirement: 'Codex instance in T3 Code configured for API billing, not a ChatGPT plan.' })
const T3_ANTIGRAVITY = t3('antigravity', 'T3 Code · Antigravity', 'thought_level', 'Antigravity enabled in T3 Code and signed in.')

const opencode = (modelPrefix: string, requirement: string) =>
  native({ via: 'OpenCode', effortOption: 'variant', modelPrefix, requirement })
const OC_CONNECT = 'Provider connected in OpenCode (`/connect`).'
const OC_CLAUDE = native({
  via: 'OpenCode · Claude Agent',
  effortOption: 'variant',
  modelPrefix: 'claude-agent/',
  modelAliases: {
    'claude-fable-5-2': 'fable',
    'claude-opus-5-6': 'opus',
    'claude-sonnet-5-6': 'sonnet',
    'claude-haiku-5-5': 'haiku',
  },
  requirement: 'Signed in with `claude auth login`, then Claude Agent connected in OpenCode.',
})

export const HARNESSES: HarnessSpec[] = [
  {
    id: 't3-code',
    label: 'T3 Code',
    description: 'Delegates to several provider instances from one thread.',
    instructionFile: 'AGENTS.md',
    requiresNativeOrchestrator: true,
    multipleSignIns: true,
    dispatch: {
      'claude-pro': T3_CLAUDE,
      'claude-max': T3_CLAUDE,
      'anthropic-api': T3_CLAUDE_API,
      'chatgpt-plus': T3_CODEX,
      'chatgpt-pro': T3_CODEX,
      'openai-api': T3_CODEX_API,
      'google-ai-pro': T3_ANTIGRAVITY,
      'google-ai-ultra': T3_ANTIGRAVITY,
      'antigravity-free': T3_ANTIGRAVITY,
      'gemini-api': t3OpenCode('google/'),
      'gemini-api-free': t3OpenCode('google/'),
      // T3 Code exposes Copilot as a single "default" model, so a given model needs the CLI.
      'copilot-pro': COPILOT_CLI,
      'copilot-pro-plus': COPILOT_CLI,
      'copilot-max': COPILOT_CLI,
      'mistral-vibe-pro': t3('acpRegistry_mistral_vibe', 'T3 Code · Mistral Vibe', 'thinking', 'Mistral Vibe enabled in T3 Code and signed in.'),
      'mistral-api': { ...t3OpenCode('mistral/'), ...OPENCODE_MISTRAL },
      'deepseek-api': t3OpenCode('deepseek/'),
      'opencode-free': t3OpenCode('opencode/'),
      'local-muse-glimmer': t3OpenCode('ollama/', 'OpenCode enabled in T3 Code, and Ollama running with the model pulled.'),
      'local-qwen4': t3OpenCode('ollama/', 'OpenCode enabled in T3 Code, and Ollama running with the model pulled.'),
      'local-qwen3.8': t3OpenCode('ollama/', 'OpenCode enabled in T3 Code, and Ollama running with the model pulled.'),
    },
    fallbackDispatch: t3('opencode', 'T3 Code · OpenCode', 'variant', 'Model declared in your OpenCode configuration.'),
    setupNotes: [
      'Delegate with `delegate_task`: pass the provider instance, model, role and effort option.',
      'Call `orchestrator_capabilities` to confirm that each instance and model is available.',
      'Instance names can differ if you renamed or added provider instances.',
      'An instance uses one sign-in. If this plan reaches a provider through both a subscription and an API, use one instance for each and confirm which is which.',
    ],
    sources: [],
  },
  {
    id: 'claude-code',
    label: 'Claude Code',
    description: 'Runs Claude subagents natively and other families through their CLIs.',
    instructionFile: 'CLAUDE.md',
    agentDir: '.claude/agents',
    requiresNativeOrchestrator: true,
    dispatch: {
      ...CLI_DISPATCH,
      'claude-pro': native({ via: 'Claude Code subagent', effortOption: 'effort', requirement: 'Claude Code signed in with this plan.' }),
      'claude-max': native({ via: 'Claude Code subagent', effortOption: 'effort', requirement: 'Claude Code signed in with this plan.' }),
      'anthropic-api': native({ via: 'Claude Code subagent', effortOption: 'effort', requirement: 'Claude Code configured for API billing.' }),
    },
    fallbackDispatch: MANUAL,
    setupNotes: [
      'Native subagents live in `.claude/agents/` (project) or `~/.claude/agents/` (user).',
      'Claude Code 2.1.277 and later reads `AGENTS.md`, but ignores it when a `CLAUDE.md` exists. If the project keeps its rules in `AGENTS.md`, add `@AGENTS.md` on its own line in `CLAUDE.md`.',
    ],
    sources: ['https://code.claude.com/docs/en/sub-agents', 'https://code.claude.com/docs/en/memory'],
  },
  {
    id: 'opencode',
    label: 'OpenCode',
    description: 'Connects most providers and local models directly.',
    instructionFile: 'AGENTS.md',
    agentDir: '.opencode/agents',
    requiresNativeOrchestrator: true,
    dispatch: {
      ...CLI_DISPATCH,
      'claude-pro': OC_CLAUDE,
      'claude-max': OC_CLAUDE,
      'anthropic-api': opencode('anthropic/', OC_CONNECT),
      'chatgpt-plus': opencode('openai/', 'Signed in with ChatGPT in OpenCode.'),
      'chatgpt-pro': opencode('openai/', 'Signed in with ChatGPT in OpenCode.'),
      'openai-api': opencode('openai/', OC_CONNECT),
      'gemini-api': opencode('google/', OC_CONNECT),
      'gemini-api-free': opencode('google/', OC_CONNECT),
      'copilot-pro': opencode('github-copilot/', 'Signed in with GitHub Copilot in OpenCode.'),
      'copilot-pro-plus': opencode('github-copilot/', 'Signed in with GitHub Copilot in OpenCode.'),
      'copilot-max': opencode('github-copilot/', 'Signed in with GitHub Copilot in OpenCode.'),
      'mistral-api': { ...opencode('mistral/', OC_CONNECT), ...OPENCODE_MISTRAL },
      'deepseek-api': opencode('deepseek/', OC_CONNECT),
      'opencode-free': opencode('opencode/', 'OpenCode Zen connected.'),
      'local-muse-glimmer': opencode('ollama/', 'Ollama running with the model pulled.'),
      'local-qwen4': opencode('ollama/', 'Ollama running with the model pulled.'),
      'local-qwen3.8': opencode('ollama/', 'Ollama running with the model pulled.'),
    },
    fallbackDispatch: native({ via: 'OpenCode', effortOption: 'variant', requirement: 'Model declared in your OpenCode configuration.' }),
    setupNotes: [
      'Native agents live in `.opencode/agents/` (project) or `~/.config/opencode/agents/` (user).',
      'Models use the `provider/model#variant` format, such as `anthropic/claude-sonnet-5-5#high`. Variants differ by model, and an unknown one fails to resolve. Run `opencode models` to confirm each ID and variant.',
      'OpenCode reads `AGENTS.md` natively. In each directory, it takes precedence over `CLAUDE.md`.',
      'OpenCode Zen free model IDs change often. Confirm the ID with `opencode models opencode`.',
    ],
    sources: ['https://opencode.ai/docs/agents/', 'https://opencode.ai/docs/models/', 'https://opencode.ai/docs/rules/', 'https://opencode.ai/docs/providers/', 'https://opencode.ai/docs/zen/'],
  },
  {
    id: 'cursor',
    label: 'Cursor',
    description: 'Calls your other subscriptions through their CLIs from the terminal.',
    instructionFile: 'AGENTS.md',
    requiresNativeOrchestrator: false,
    cloudSession: true,
    dispatch: CLI_DISPATCH,
    fallbackDispatch: MANUAL,
    setupNotes: [
      'Cursor sends every request through its own servers, even with your own API key. Without Privacy Mode, it may also train on your code and prompts.',
      'Models in the Cursor picker are billed by Cursor, not by the subscriptions in this plan. Select the closest match to the orchestrator yourself.',
      'Cursor reads `AGENTS.md` (and `CLAUDE.md`) at the project root. Nested files are reported to load unreliably, so keep the block at the root.',
      'Do not copy the block into `.cursor/rules/*.mdc` as well: Cursor loads both sources and the rules would be duplicated. Use a `.mdc` rule only if you need file-scoped `globs`.',
    ],
    sources: ['https://cursor.com/docs/rules', 'https://cursor.com/help/customization/rules', 'https://cursor.com/en-US/data-use'],
  },
  {
    id: 'antigravity',
    label: 'Antigravity',
    description: 'Runs Gemini natively, plus Claude on paid Google AI plans. Other families run through their CLIs.',
    instructionFile: 'AGENTS.md',
    requiresNativeOrchestrator: true,
    dispatch: {
      ...CLI_DISPATCH,
      'google-ai-pro': native({ via: 'Antigravity subagent', requirement: 'Antigravity signed in with this plan.' }),
      'google-ai-ultra': native({ via: 'Antigravity subagent', requirement: 'Antigravity signed in with this plan.' }),
      'antigravity-free': native({ via: 'Antigravity subagent', requirement: 'Antigravity signed in.' }),
    },
    fallbackDispatch: MANUAL,
    setupNotes: [
      'Antigravity reads `AGENTS.md`, `GEMINI.md` and `.agents/rules/` from the working folder up to the repository root, and merges them. `AGENTS.md` is always active and needs no frontmatter.',
      'The CLI and Gemini CLI share `~/.gemini/GEMINI.md`, so keep the Sluice block in the project `AGENTS.md`, not in that file.',
      'Skills live in `.agents/skills/<name>/SKILL.md` (project) or `~/.gemini/config/skills/` (global).',
      'Custom subagents live in `.agents/agents/`. This bundle does not generate them, because their model field was not verified.',
    ],
    sources: ['https://antigravity.google/docs/rules', 'https://antigravity.google/docs/skills', 'https://antigravity.google/docs/customization-discovery', 'https://antigravity.google/docs/cli/headless', 'https://antigravity.google/docs/subagents', 'https://antigravity.google/docs/cli/best-practices'],
  },
  {
    id: 'generic',
    label: 'Generic',
    description: 'Any agent that reads AGENTS.md. Every handoff is manual.',
    instructionFile: 'AGENTS.md',
    requiresNativeOrchestrator: false,
    dispatch: {},
    fallbackDispatch: MANUAL,
    setupNotes: ['Nothing is assumed about your agent, so you carry each brief and result between tools.'],
    sources: ['https://agentskills.io/specification'],
  },
]

export const HARNESS_BY_ID = Object.fromEntries(HARNESSES.map((h) => [h.id, h])) as Record<HarnessId, HarnessSpec>

export function dispatchRule(harness: HarnessId, accessId: string): DispatchRule {
  const spec = HARNESS_BY_ID[harness]
  return spec.dispatch[accessId] ?? spec.fallbackDispatch
}
