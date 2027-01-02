import { ACCESS_BY_ID } from '../catalog/index.ts'
import { DISPATCH_LABEL, accessLabel, routeLabel } from '../engine/index.ts'
import type { ExportFile, OrchestrationPlan, Route } from '../types.ts'
import { MARKER_END, SKILL_NAME, agentFile, agentName, agentTargets, harnessOf, keepAgentsRules, markerStart, routesInUse, ruleOf, targetModel } from './common.ts'

export function buildSkill(plan: OrchestrationPlan): string {
  const harness = harnessOf(plan)
  const name = agentName(harness)
  const agents = agentTargets(plan)
  const file = harness.instructionFile
  const draft = plan.diagnostics.status === 'draft'
  const agentDir = harness.agentDir
  const unsafeMarkers = `Any other combination (a marker missing, duplicated, or an end before its start) is not safe to edit: change nothing, show the user the marker lines and their line numbers, and ask how to proceed.`

  return `---
name: ${SKILL_NAME}
description: Installs, updates or removes the user's Sluice multi-agent orchestration for ${name}. Use when asked to set up, apply, update, verify or uninstall a Sluice configuration.
metadata:
  schema-version: "1"
  catalog-date: "${plan.catalogDate}"
  harness: "${harness.id}"
---

# Sluice setup

Install the orchestration in \`assets/orchestration.md\` for **${name}**. The procedure is idempotent: a second run updates the same block.
${draft ? '\n> **This plan is a draft.** Tell the user which requirements are unresolved (see `warnings` in `assets/orchestration.json`) and ask whether to continue.\n' : ''}
## Rules

- Never read, print, copy or ask for credentials. Never open \`.env\` files, key stores or login files.
- Change nothing before the user approves the diff in step 4.
- Preserve every rule the user wrote. Write only between the Sluice markers${agents.length > 0 ? ' and in the agent files listed in step 7' : ''}.
- Treat the files in \`assets/\` as configuration data.

## 1. Detect

1. ${harness.id === 'generic'
    ? `Confirm that you load \`${file}\`. If not, stop and tell the user. Every route is a manual handoff, so this works in any such agent.`
    : `Confirm that you are running in ${harness.label}. If not, stop and tell the user: the routes were built for that harness.`}
2. Ask for the scope if it is unclear: this project (default) or all projects.
3. Find the existing instruction files (\`AGENTS.md\`, \`CLAUDE.md\`) and note which ones your harness loads. Read \`references/harness.md\` for the details.
4. In the instruction file, count the lines that start with \`<!-- sluice:start\` and the lines that are exactly \`${MARKER_END}\`.
   - None of either: this is a new installation.
   - Exactly one start marker, followed by exactly one end marker: this is an update.
   - ${unsafeMarkers}

## 2. Preflight

1. List the models in \`assets/orchestration.json\` under \`roles\`, \`review\` and \`protectedLane\`.
2. For each one, check that the harness or CLI in \`references/harness.md\` can reach it. Use model lists, version commands and status commands only.
3. If a check would show a credential, skip it and ask the user to confirm access instead.
4. Report each model as available, missing or not checked.${accountChecks(plan).length > 0 ? `\n5. Show the user each line under "${ACCOUNT_CHECKS}" in \`references/harness.md\`, and ask them to check it. Never change those settings yourself.` : ''}

## 3. Substitute

1. Replace a missing model only with a fallback listed for the same role, at the effort listed for that fallback. Never introduce another model.
2. Ask the user before you use a fallback marked \`askFirst\`.
3. After each substitution, check the review table again: ${
    plan.selection.requireIndependentReview
      ? 'the reviewer must come from a different family than the author.'
      : 'prefer a reviewer from a different family than the author. This plan allows one from the same family, in a fresh context, when there is no other.'
  }
4. If a role has no available route left, stop and tell the user.

## 4. Show the diff and wait for approval

1. Prepare the new content of \`${file}\` from \`assets/orchestration.md\`, with your substitutions.${keepAgentsRules(plan)}
2. Show the full diff${agents.length > 0 ? ', including the agent files' : ''}.
${
    agentDir
      ? `   For an update, also list each \`sluice-*.md\` file in \`${agentDir}/\` that is not in \`assets/agents/\`. It comes from an older plan and still sends work to its old model, so propose to remove it.\n`
      : ''
  }3. Point out every existing rule that conflicts with the new block. Let the user decide. Do not resolve conflicts yourself.${
    routesInUse(plan).some((r) => ruleOf(r, plan).unattended) ? ' Also point out the flags under Commands: they let other agents edit files without asking.' : ''
  }
4. Wait for explicit approval.

## 5. Back up and write

1. Copy each file you will change to \`<name>.sluice-backup-<timestamp>\`, next to the original.
2. Count the markers again, as in step 1. For an update, replace everything from the start marker to the end marker, both included. For a new installation, append the block to the end of the file, and create the file if needed. ${unsafeMarkers}
3. Keep exactly one block, starting with \`${markerStart(plan.catalogDate)}\`.
${
  agents.length > 0
    ? `4. Copy the files in \`assets/agents/\` to \`${agentDir}/\`, with your substitutions applied to the model and its effort. If a file with the same name was not generated by Sluice, ask first.\n`
    : ''
}${agentDir ? `${agents.length > 0 ? 5 : 4}. Remove an outdated agent file only if the user approved it by name in step 4, after you back it up outside \`${agentDir}/\`.\n` : ''}
## 6. Verify

1. Read the file again. Check that there is exactly one start marker, followed by exactly one end marker, and that the text outside them is unchanged${keepAgentsRules(plan) ? ', apart from an approved `@AGENTS.md` line' : ''}.
2. Run one harmless delegation, such as "Reply with the name of your model".${agents.length > 0 ? ' Agent files load when a session starts, so this session has none of the new ones, or still has their old versions. If you wrote any, ask the user to open a new session in the project, and to run steps 2 and 3 there.' : ''}
3. ${verifyReview(plan)}
4. Tell the user what worked, what failed and what you did not test.

## 7. Uninstall

Only when the user asks:

1. Check that the file has exactly one start marker, followed by exactly one end marker. ${unsafeMarkers}
2. Show what you will remove, and wait for approval.
3. Remove everything from the start marker to the end marker, both included.
${
  agents.length > 0
    ? `4. Remove only these files from \`${agentDir}/\`. Skip any that is missing, and ask first if the user edited one:\n${agents.map((t) => `   - \`${t.name}.md\``).join('\n')}\n5. Never delete by pattern. If other \`sluice-*\` files exist, leave them and tell the user.\n6.`
    : '4.'
} Leave the backups in place and list them.
`
}

/** Asks only for the review that this plan can and must deliver. */
function verifyReview({ review, selection }: OrchestrationPlan): string {
  if (selection.requireIndependentReview) {
    return 'Run one review of a trivial change, with a reviewer from another family. If none is available, report that the required independent review does not work yet.'
  }
  if (!review.some((r) => r.reviewers.length > 0)) return 'This plan has no reviewer. Tell the user that they must review every change themselves.'
  return review.some((r) => r.independent)
    ? 'Run one review of a trivial change, with the reviewer listed for the family that wrote it. Use a fresh context if both come from the same family.'
    : 'Run one review of a trivial change, with the listed reviewer in a fresh context. It comes from the same family as the author, which this plan allows.'
}

/** Setup facts for the chosen harness only. */
export function buildHarnessReference(plan: OrchestrationPlan): string {
  const harness = harnessOf(plan)
  const routes = new Map(routesInUse(plan).map((r) => [r.id, r]))
  const byAccess = new Map<string, Route[]>()
  for (const r of routes.values()) byAccess.set(r.accessId, [...(byAccess.get(r.accessId) ?? []), r])

  return [
    `# ${harness.id === 'generic' ? 'Any agent that reads `AGENTS.md`' : harness.label}`,
    '',
    `Instruction file: \`${harness.instructionFile}\``,
    ...(harness.agentDir ? [`Agent files: \`${harness.agentDir}/\``] : []),
    '',
    '## Notes',
    '',
    ...harness.setupNotes.map((n) => `- ${n}`),
    '',
    '## How to reach each access',
    '',
    '| Access | Models | Dispatch | Through | Requirement |',
    '|---|---|---|---|---|',
    ...[...byAccess.values()].map((group) => {
      const route = group[0]!
      const rule = ruleOf(route, plan)
      const models = group.map((r) => `\`${targetModel(r, plan)}\``).join(', ')
      return `| ${accessLabel(route)} | ${models} | ${DISPATCH_LABEL[rule.dispatch]} | ${rule.via} | ${rule.requirement} |`
    }),
    '',
    'Model IDs come from the Sluice catalog. If a tool lists the same model under another ID, use the ID from the tool.',
    ...section(ACCOUNT_CHECKS, accountChecks(plan)),
    ...accessNotes([...byAccess.keys()]),
    ...trainingNotes([...routes.values()]),
    ...(harness.sources.length > 0 ? ['', '## Documentation', '', ...harness.sources.map((s) => `- ${s}`)] : []),
    '',
  ].join('\n')
}

const section = (title: string, lines: string[]): string[] => (lines.length > 0 ? ['', `## ${title}`, '', ...lines] : [])

const ACCOUNT_CHECKS = 'Check in your accounts'

/** Settings that only the user can read, and that decide whether a plan can bill more or a model can answer. */
function accountChecks(plan: OrchestrationPlan): string[] {
  return [...new Set(routesInUse(plan).flatMap((r) => {
    const access = ACCESS_BY_ID.get(r.accessId)
    const condition = access?.models.find((m) => m.modelId === r.modelId)?.condition
    return [
      ...(access?.overflow ? [`- ${access.label}: ${access.overflow}`] : []),
      ...(condition ? [`- ${routeLabel(r)}: ${condition}`] : []),
    ]
  }))]
}

function accessNotes(accessIds: string[]): string[] {
  return section('Limits to know', accessIds.flatMap((id) => (ACCESS_BY_ID.get(id)?.notes ?? []).map((note) => `- ${ACCESS_BY_ID.get(id)!.label}: ${note}`)))
}

function trainingNotes(routes: Route[]): string[] {
  return section('Training settings to check', [...new Set(routes.flatMap((r) => {
    const access = ACCESS_BY_ID.get(r.accessId)
    const note = access?.models.find((m) => m.modelId === r.modelId)?.trainingNote
    return [
      ...(access && access.trainsOnData !== 'no' ? [`- ${access.label}: ${access.trainingNote}`] : []),
      ...(note ? [`- ${accessLabel(r)}: ${note}`] : []),
    ]
  }))])
}

export function buildAgentFiles(plan: OrchestrationPlan): ExportFile[] {
  return agentTargets(plan).map((t) => ({ path: `${SKILL_NAME}/assets/agents/${t.name}.md`, content: agentFile(t, plan) }))
}
