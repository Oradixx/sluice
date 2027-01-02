# Sluice
## Hydraulic plaster and dye

Sluice is a cast plaster table with canals carved into it. Each model family is a tracer dye. Water leaves the orchestrator at the top, runs down through a gate into an author basin, then drains into a reviewer from another family at the bottom. A dry canal is a route that exists but does not run. The table carries the state, and engraved text always says the same thing in words.

## Materials

| Material | Used for | How |
| --- | --- | --- |
| Table | Page ground | `--base` with a static, low-contrast plaster grain |
| Carving | Canals, basins, wells, view and mode switches, search | `--well` with `--well-shadow`, or the relief renderer |
| Raised stone | Setting chips and their panels, inspector, simulator, Export panes, dialogs | `--panel` with `--shadow` |
| Engraving | Captions beside basins, gauges | Ink with a one-pixel `--groove` |
| Dye | Family of the model at that point | `src/hydraulic/dyes.ts` |

Two lamps light the same table. **Daylight** is the default. **UV light** turns the table dark and makes the dyes glow. The choice is stored under `sluice:light`, and `?light=uv` overrides it until the user switches.

| Token | Daylight | UV |
| --- | --- | --- |
| base, panel, raise, well | #E2E5E2, #F1F3F1, #FAFBFA, #CDD3D0 | #110E1E, #1B1730, #2A2448, #090713 |
| ink, ink2 | #10262C, #465A5F | #EFECFB, #B3ACCF |
| edge (control borders) | #6B7874 | #837CAB |
| alert, ask | #9C2B16, #7A4100 | #FFA08E, #FFC47A |

## Dyes

| Family | Mark | Dye | Fill |
| --- | --- | --- | --- |
| Anthropic | AN | #F0287D | #C4125A |
| OpenAI | OA | #16BF5C | #0A743A |
| Google | GO | #2463F2 | #1A4BC9 |
| Mistral | MI | #FF8A1F | #A84B00 |
| DeepSeek | DS | #7B3CEB | #5F27BE |
| Meta | ME | #E5402C | #B02716 |
| Qwen | QW | #0BB0C4 | #04707D |
| Z.ai | ZA | #4F5FE0 | #3A48B8 |
| Moonshot | MO | #3A4A86 | #27345F |
| MiniMax | MM | #B8325A | #8C1F41 |
| xAI | XA | #6E7886 | #4A525D |
| Xiaomi | XI | #E8B50C | #7D5E00 |
| StepFun | SF | #12A08C | #0A6B5D |
| Tencent | TE | #2AA3F0 | #0B69A8 |
| SubQ | SQ | #C03FD0 | #8E249C |
| Amazon | AM | #A8683A | #7A4620 |
| Microsoft | MS | #5D8AA8 | #3A6179 |
| InclusionAI | IN | #8BD04A | #3F7A12 |
| Other | OT | #93A01C | #5C660A |

The first seven read as separate colors side by side. With more families, some come close, and the mark tells them apart.

`dye` colors water only. `fill` is the darker cut that carries white text, at 4.5:1 or more. Every dye on a control comes with its two-letter mark, so review independence never depends on color vision. Dyes mean family and nothing else: use ink, alert and ask for actions and status.

## Typography

Self-hosted Mona Sans (variable weight and width) for everything, and Spline Sans Mono for files and identifiers. Captions tighten the width axis on narrow tables before they wrap. Long model IDs wrap, then end in an ellipsis after three lines, with the full name in the tooltip and the inspector. Use tabular numerals and sentence case.

## Layout

The header holds identity, views, global actions and the lamp. One strip of controls sits below it and the table takes everything else.

- **Setting chips**: Preset, Goal, Runs in, Stack and Limits. Each states its current value and opens one panel under itself. The panel stops before Direct work, so the orchestrator stays in sight. Stack docks and moves the table aside when at least 960px remain for it. Below 1240px, chips show names only.
- **Settings** stay few. Show one only when it can change the plan: the local context length needs a local model. Say what a choice does right under it, as the budget does. No budget weakens a plan that the user already pays for: Free only picks lighter models only for a team without any subscription. The custom model form asks for a name, an access and a family. The rest waits in a closed section, with cautious defaults.
- **Mode controls**: Routes or Reviews, Backups, and Simulate a task.
- **Gauges**: five counts with their denominators, engraved in the free corners beside the orchestrator. Each opens the decision behind it. Never aggregate them into a score. On phones the five 44px buttons share one row when they fit. Keep fractions, the word Blocks and full accessible names. Wrap in groups of three and two for narrow screens, large text or long counts.
- **Inspector**: docks beside the table from 1400px and slides over it below.
- **Task simulator**: a bar under the table with setup, the current step and the trace. It keeps its own height, so it never covers the table. The table scrolls to the active basin.

Below 768px, views move to the bottom, and panels and the inspector become bottom sheets. Controls wrap and never scroll sideways.

## The table

The river runs from top to bottom: the orchestrator, seven specialists on two staggered tiers, then a row of review basins. **Specialists never move.** Their order is always Design & UI, Standard coding, Complex coding, Architecture, Writing, Research, Mechanical. Changing a setting changes the dye, the gate and the reviewer, so two plans compare at a glance. Adjacent specialists of one family share a review basin. When the family appears again, it gets another basin. Basins and their inlets follow the same left-to-right order as the authors, so review canals never cross. Up to four basins have captions beside them. Larger groups put captions underneath. Basin length follows effort.

- **Direct work** is a spillway on the left of the orchestrator, with its own gate and backup. Its review canal only appears while a simulation uses it: it passes below the Direct work label, then runs down the empty left edge.
- **Gates** stand at the entrance of each author basin. A plate slides in a slot carved across the canal, between two stone piers. Open, it waits on the free bank with its handle out. Shut, it spans the water, which stops against it. The plate is ink, and turns alert when the simulated task finds it shut.
- **Before the click**, hovering or focusing a gate nudges the plate, says who would take over and dots the way around. The same words describe the button to screen readers. Keep them in `playback.ts`, next to the state of the gate.
- **An outage is never local.** When a route or a quota fails, every gate that depends on it shuts, and its basin says why. Only the gate of the simulated task turns alert.
- **Closing a gate** opens the simulator with Primary unavailable. It picks a matching sample, or sets the type of work when the user typed a task, and keeps the other scenario flags. Only a run launched from a gate names that role and its unavailable primary on the first step. Show the selected backup there if one exists, before it takes over.
- **Backup loops** leave upstream of the gate, go around the author basin and rejoin below it. The loop stays dry around a small basin in the backup's dye until a fallback runs. The Backups switch hides every loop except the active one.
- **A simulation** drains every canal outside the traced task. Text never fades: inactive names move from ink to ink2, which stays above 4.5:1. The drained primary says why, and the backup that takes over says Active fallback. Direct work and cross-family backups use the nearest basin for the actual author family. Dry drains that would cross that path stop before the bend or the exit from the shared rail until the simulation ends.
- **Excluded roles** keep their carved, dry lane, with a shut gate and "No route".

Below 960px of table width, the two tiers become one **vertical river**. A trunk runs down the left edge and each author branches off it in the same order, Direct work first. Neighbors of one family drain into a shared review basin right below them, on the right. On both layouts, repeats open the same family review. Each basin has its own focus target and describes its authors to screen readers. Gauges and Reviews count each family once. Families used only for backups keep a separate basin after the specialist groups. On wide tables, unconnected basins wrap onto a second row when the space per basin would fall below 120px. A simulated backup always drains into the first row.

When review basins extend below the table viewport, the footer offers a shortcut to the first one and moves keyboard focus there. Count actual basins, including repeats. Restore the usual hint when the review rows come into view. On the vertical river, use the first reviewer as the landmark because the others alternate with authors.

**Text never meets water.** `Schematic.tsx` measures the height of every caption with the real font, and the layout places tiers and canals around it. A longer name makes the table taller, never denser. `scripts/check-overlaps.mjs` checks this and tests the rendered review paths for intersections in Chrome.

## Reviews

The same plaster carries one fork per author family, including families that only write as a backup. Read from left to right, or down the page below 760px of table width. The author lists primary roles first and separates backup-only roles. A filled canal leads to the preferred reviewer. A narrower dry branch leads to the smaller basin marked Next in line. Its dye identifies the replacement. The Backups switch leaves its space in the strip so the layout selector stays put.

Reviews run only for critical work or on request. State independence once and put exceptions beside the affected reviewer. Call out same-family or self-review, weak reviewers and limits that block other families. When no other family can review, tell the user to check critical work too. Leave only missing reviewers dry. Every basin opens the family inspector, including a dry basin. Selecting the replacement shows its own model, effort and access. Reviewers cannot be pinned.

The buttons wrap naturally. `useReviewScene.ts` measures their focus rings and places a single relief underneath them. The rings and the text share the same keyboard and pointer targets.

## Start and Export

Start asks for access first, the only question without a default answer. The tiers of one plan share a row, and the well of each tier fills with the dyes it brings. The full list of models is in a tooltip, or under the checked tier on touch screens. The usual plans stay in sight. One button names and opens the other providers, and the search covers every provider, plan, tool and model. Stack follows the same rule. Every goal explains itself before the click. The bar at the bottom names who leads, codes, researches and reviews. It also gives the first blocking reason, or says that no other family can review. Leaving Start by any tab applies the choices, with Undo.

Start writes the product name as one canal. Each owned family adds its dye to the stream and sends a surge through it. The current then drifts while the name is in sight, and rests 20 seconds after the last pointer move. Export ends in one outlet with a gate of two plates: open when the bundle is deployable, shut with water held back while a critical warning remains. A missing independent review is only a warning. A draft stays downloadable, with each remedy one click away above the files. The instruction to turn training off in the provider's settings always comes before the boxes that confirm it, in Limits.

## Rendering

`src/hydraulic/` owns every browser and graphics call. `src/graph/` stays pure and provides IDs, nodes and edges.

| File | Role |
| --- | --- |
| `geometry.ts` | Wide and vertical table layouts, and where the dye goes. Pure and tested |
| `relief.ts` | WebGL2 and Canvas2D renderers, animation loop, context loss |
| `HydraulicCanvas.tsx` | React wrapper and SVG renderer |
| `StartWordmark.tsx`, `ExportGate.tsx` | The two other tables |

Real buttons and SVG paths lie over the relief in the same coordinates. The relief is decorative and hidden from assistive technology.

- WebGL2 with the default power preference, then Canvas2D, then SVG. A lost context falls back to Canvas2D until the browser restores it.
- Water runs faster in the middle of a canal than along its banks, so dyes meet in tongues. Ripples come from one small tile of waves that stores slope and curvature. Curvature tells where light gathers on the bed. Turn the tile against the canals, or it repeats along the straight ones. The current is smoothed where canals cross, or a seam shows.
- The distance field is computed once per layout. Frames run only while dye settles, a layout changes, a simulation plays, the pointer crosses water or Start drifts. Then rendering stops. Hidden tabs, hidden views and a name scrolled out of sight never draw. Nothing draws more than about 60 times a second.
- Slow frames lower the resolution before they slow the interface.
- Reduced motion, including a change while the page is open, draws still frames without caustics, ripples or transitions.

## Interaction and trust

Panels and the inspector take focus when they open, close on Escape and return focus to their chip or basin. While they cover the table, they also keep Tab inside.

Show the example label until the first edit or dismissal. Keep undo available across presets and reset. During a simulation, the inspector separates the planned primary, the active author and the reviewing model. Explain routing choices, exclusions and editorial confidence in context. Confirm a training opt-out only after the user changed the provider setting. Ask for access type only, and keep credentials out of the interface. Identify simulations as local previews.
