import type { Provider } from '../types.ts'
import { ACCESSES } from './accesses.ts'

const LABELS: [id: string, label: string][] = [
  ['anthropic', 'Anthropic'],
  ['openai', 'OpenAI'],
  ['google', 'Google'],
  ['github', 'GitHub Copilot'],
  ['mistral', 'Mistral'],
  ['deepseek', 'DeepSeek'],
  ['opencode', 'OpenCode'],
  ['local', 'Local models'],
]

/** Accesses grouped for the "Your stack" picker. */
export const PROVIDERS: Provider[] = LABELS.map(([id, label]) => ({
  id,
  label,
  accesses: ACCESSES.filter((a) => a.providerId === id),
}))
