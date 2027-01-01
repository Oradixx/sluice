interface FamilyRecord {
  /** The lab, as shown in reviews. */
  label: string
  /** What people call its models. */
  line: string
  /** Two letters, so a family never depends on color vision. */
  mark: string
  /** Colors water. Never a text background. */
  dye: string
  /** The darker cut of the same dye: white text on it stays above 4.5:1. */
  fill: string
}

/**
 * Labs that train base weights. A reseller is never one. Every list of families derives
 * from this record, and its order is the order of the dyes in a shared stream.
 */
export const FAMILIES = {
  anthropic: { label: 'Anthropic', line: 'Claude', mark: 'AN', dye: '#F0287D', fill: '#C4125A' },
  openai: { label: 'OpenAI', line: 'GPT', mark: 'OA', dye: '#16BF5C', fill: '#0A743A' },
  google: { label: 'Google', line: 'Gemini', mark: 'GO', dye: '#2463F2', fill: '#1A4BC9' },
  mistral: { label: 'Mistral', line: 'Mistral', mark: 'MI', dye: '#FF8A1F', fill: '#A84B00' },
  deepseek: { label: 'DeepSeek', line: 'DeepSeek', mark: 'DS', dye: '#7B3CEB', fill: '#5F27BE' },
  meta: { label: 'Meta', line: 'Muse', mark: 'ME', dye: '#E5402C', fill: '#B02716' },
  qwen: { label: 'Qwen', line: 'Qwen', mark: 'QW', dye: '#0BB0C4', fill: '#04707D' },
  zai: { label: 'Z.ai', line: 'GLM', mark: 'ZA', dye: '#4F5FE0', fill: '#3A48B8' },
  moonshot: { label: 'Moonshot', line: 'Kimi', mark: 'MO', dye: '#3A4A86', fill: '#27345F' },
  minimax: { label: 'MiniMax', line: 'MiniMax', mark: 'MM', dye: '#B8325A', fill: '#8C1F41' },
  xai: { label: 'xAI', line: 'Grok', mark: 'XA', dye: '#6E7886', fill: '#4A525D' },
  xiaomi: { label: 'Xiaomi', line: 'MiMo', mark: 'XI', dye: '#E8B50C', fill: '#7D5E00' },
  stepfun: { label: 'StepFun', line: 'Step', mark: 'SF', dye: '#12A08C', fill: '#0A6B5D' },
  tencent: { label: 'Tencent', line: 'Hy', mark: 'TE', dye: '#2AA3F0', fill: '#0B69A8' },
  subq: { label: 'SubQ', line: 'Savant', mark: 'SQ', dye: '#C03FD0', fill: '#8E249C' },
  amazon: { label: 'Amazon', line: 'Ergo', mark: 'AM', dye: '#A8683A', fill: '#7A4620' },
  microsoft: { label: 'Microsoft', line: 'MAI', mark: 'MS', dye: '#5D8AA8', fill: '#3A6179' },
  inclusionai: { label: 'InclusionAI', line: 'Ling', mark: 'IN', dye: '#8BD04A', fill: '#3F7A12' },
  other: { label: 'Other', line: 'Other', mark: 'OT', dye: '#93A01C', fill: '#5C660A' },
} satisfies Record<string, FamilyRecord>

/** Lab that trained the base weights, never the reseller. */
export type Family = keyof typeof FAMILIES

export const FAMILY_IDS = Object.keys(FAMILIES) as [Family, ...Family[]]
