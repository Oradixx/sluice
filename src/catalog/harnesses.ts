import type { DispatchRule, HarnessId, HarnessSpec } from '../types.ts'
import { ACCESSES } from './accesses.ts'
import { reachThrough } from './tools.ts'

const MANUAL: DispatchRule = {
  dispatch: 'manual',
  via: 'Manual handoff',
  requirement: 'Open the tool yourself, paste the delegation brief, and bring the result back.',
}
const DECLARED = 'Model declared in your OpenCode configuration.'

export const HARNESSES: HarnessSpec[] = [
  {
    id: 't3-code',
    label: 'T3 Code',
    description: 'Delegates to several provider instances from one thread.',
    instructionFile: 'AGENTS.md',
    requiresNativeOrchestrator: true,
    multipleSignIns: true,
    hasShell: true,
    fallbackDispatch: { dispatch: 'native', via: 'T3 Code · OpenCode', instance: 'opencode', effortOption: 'variant', requirement: DECLARED },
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
    hasShell: true,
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
    hasShell: true,
    fallbackDispatch: { dispatch: 'native', via: 'OpenCode', effortOption: 'variant', requirement: DECLARED },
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
    hasShell: true,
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
    hasShell: true,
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
    label: 'Another tool',
    description: 'Any agent that reads AGENTS.md. Every handoff is manual.',
    instructionFile: 'AGENTS.md',
    requiresNativeOrchestrator: false,
    hasShell: false,
    fallbackDispatch: MANUAL,
    setupNotes: ['Nothing is assumed about your agent, so you carry each brief and result between tools.'],
    sources: ['https://agentskills.io/specification'],
  },
]

export const HARNESS_BY_ID = Object.fromEntries(HARNESSES.map((h) => [h.id, h])) as Record<HarnessId, HarnessSpec>

const RULES = new Map(HARNESSES.map((h) => [h.id, new Map(ACCESSES.map((a) => [a.id, reachThrough(h, a)]))]))

export function dispatchRule(harness: HarnessId, accessId: string): DispatchRule {
  return RULES.get(harness)!.get(accessId) ?? HARNESS_BY_ID[harness].fallbackDispatch
}
