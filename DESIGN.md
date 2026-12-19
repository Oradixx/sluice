# Sluice
## The modern engineering manual

Sluice helps engineers turn available AI access into an inspectable routing plan. The workspace is a working diagram. Keep the route readable from left to right, the configuration close to it, and deployment one action away.

### Layout

A 56px header holds identity, view navigation and global actions. The 48px diagnostic strip reports counts with denominators. Each metric opens its underlying decision or changes the relevant layer. Never aggregate them into a score.

Use a 320px configuration column and a flexible canvas. At 1280–1615px the inspector occupies the configuration column. At 1616px and above it docks on the right. Smaller screens use overlays. Below 768px, stack navigation under the wordmark, default to the role list and open details in a bottom sheet. Keep diagnostics and diagram controls independently scrollable.

### Type and surfaces

Use self-hosted Space Grotesk 600 for headings and the wordmark, Inter 400–600 for controls and prose, and IBM Plex Mono 400–500 for coordinates, measurements, identifiers and generated files. Use tabular numerals. Section headings are 16px, panel titles 19px, and body text 13px. Keep labels sentence case.

Use the following semantic colors from the stylesheet. Tinted backgrounds always take ink or secondary ink. Use one-pixel rules, small radii, and whitespace to separate controls. Avoid gradients, glow and glass effects.

| Purpose | Tokens in order | Values |
| --- | --- | --- |
| Ground | paper, surface, surface-muted, surface-ink | #F6F5F0, #FFFEFA, #EEEDE7, #202421 |
| Text | ink, ink-secondary, ink-muted, ink-inverse | #1C211F, #505852, #68716A, #FAFAF6 |
| Rules | line, line-strong, grid | #DCDDD5, #B9BEB5, #D9DCD3 |
| Actions | accent, accent-hover, accent-soft | #204ED8, #163DB6, #E8EEFF |
| Independent review | review, review-soft | #08745A, #E2F3EB |
| Fallback | fallback, fallback-soft | #A64B13, #FCECDD |
| Blocked or invalid | danger, danger-soft | #B33131, #FCE8E5 |

### Diagram conventions

Align SVG paths and real HTML buttons to the same 960px coordinate space. Each 72px lane contains a 56px node. The 20px dotted grid and registration marks belong only on the drawing surface. Preserve the model name as the strongest line, with role, access and dispatch above it.

Cobalt solid 2px paths delegate work. Jade 1.75px paths terminate in diamonds for review. Burnt orange 1.5px paths with a 6px dash and 5px gap bypass reviewers to reach fallback authors. Emphasize the current step with a 3px trace and an outlined node. Disable motion for reduced-motion preferences. Pair every dispatch glyph with an accessible name and keep the legend visible.

### Interaction and trust

Show the example label until the first edit or dismissal. Keep undo available across presets and reset. Explain routing choices, exclusions and editorial confidence in context. Ask for access type only. Keep credentials out of the interface. Clearly identify simulations as local previews. Mark draft exports and surface remedies before deployment.
