import type { ExportArtifacts, ExportFile, OrchestrationPlan } from '../types.ts'
import { SKILL_NAME, agentName, agentTargets, harnessOf, keepAgentsRules } from './common.ts'
import { buildJson } from './json.ts'
import { buildInstructions } from './markdown.ts'
import { buildAgentFiles, buildHarnessReference, buildSkill } from './skill.ts'

export { MARKER_END, SKILL_NAME, markerStart } from './common.ts'
export { buildZip } from './zip.ts'

export const ZIP_NAME = 'sluice-orchestration.zip'

/** Every artifact derives from the plan alone, so the UI, the simulator and the files cannot disagree. */
export function buildExportArtifacts(plan: OrchestrationPlan): ExportArtifacts {
  const instructions: ExportFile = { path: harnessOf(plan).instructionFile, content: buildInstructions(plan) }
  const skill: ExportFile = { path: `${SKILL_NAME}/SKILL.md`, content: buildSkill(plan) }
  const json: ExportFile = { path: `${SKILL_NAME}/assets/orchestration.json`, content: buildJson(plan) }
  const setupPrompt = getSetupPrompt(plan)
  return {
    instructions,
    skill,
    json,
    files: [
      { path: 'INSTALL.md', content: buildInstallGuide(plan, setupPrompt) },
      instructions,
      skill,
      { path: `${SKILL_NAME}/assets/orchestration.md`, content: instructions.content },
      json,
      { path: `${SKILL_NAME}/references/harness.md`, content: buildHarnessReference(plan) },
      ...buildAgentFiles(plan),
    ],
    zipName: ZIP_NAME,
    setupPrompt,
    deployable: plan.diagnostics.status === 'ready',
  }
}

/** Paste into the agent after unzipping the bundle. */
export function getSetupPrompt(plan: OrchestrationPlan): string {
  const harness = harnessOf(plan)
  return [
    `Read \`${SKILL_NAME}/SKILL.md\` and follow it to set up my Sluice orchestration${harness.id === 'generic' ? '' : ` in ${harness.label}`}.`,
    'Check which models are available without reading or printing any credential.',
    'Show me the full diff and wait for my approval before you change a file.',
  ].join('\n')
}

function buildInstallGuide(plan: OrchestrationPlan, setupPrompt: string): string {
  const harness = harnessOf(plan)
  const manual = agentTargets(plan).length > 0 ? ` and copy \`${SKILL_NAME}/assets/agents/\` to \`${harness.agentDir}/\`` : ''
  return `# Install your Sluice orchestration

For ${harness.id === 'generic' ? 'any agent that reads `AGENTS.md`' : harness.label}. Catalog verified on ${plan.catalogDate}.${plan.diagnostics.status === 'draft' ? '\n\n**This plan is a draft.** Resolve its critical warnings in Sluice before you rely on it.' : ''}

1. Unzip the bundle outside your project, then copy the \`${SKILL_NAME}\` folder into the project.
2. Open ${agentName(harness)} in the project and paste this prompt:

   \`\`\`text
${setupPrompt.replace(/^/gm, '   ')}
   \`\`\`

3. Review the diff and approve it. The agent then verifies the setup and reports what it tested.

To install by hand instead, append the content of the bundled \`${harness.instructionFile}\` to your project's \`${harness.instructionFile}\`${manual}. Do not replace a file that already has your own rules.${keepAgentsRules(plan)}

The bundle contains no scripts and no credentials.
`
}
