# Sluice
## Hydraulic plaster and dye

Sluice is a cast plaster table with canals carved into it. Each model family is a tracer dye. Water leaves the orchestrator, passes a gate, fills an author basin, then drains into a reviewer from another family. A dry canal is a route that exists but does not run. The table carries the state, and engraved text always says the same thing in words.

## Materials

| Material | Used for | How |
| --- | --- | --- |
| Table | Page ground | `--base` with a static, low-contrast plaster grain |
| Carving | Canals, basins, wells, tabs, search | `--well` with `--well-shadow`, or the relief renderer |
| Raised stone | Configure, inspector, simulator, Export panes, dialogs | `--panel` with `--shadow` |
| Engraving | Stage headers and node text | Ink with a one-pixel `--groove` |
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
| Other | OT | #93A01C | #5C660A |

`dye` colors water only. `fill` is the darker cut that carries white text, at 4.5:1 or more. Every dye on a control comes with its two-letter mark, so review independence never depends on color vision. Dyes mean family and nothing else: use ink, alert and ask for actions and status.

## Typography

Self-hosted Mona Sans (variable weight and width) for everything, and Spline Sans Mono for files, identifiers and stage numbers. Model names are 15.5px semibold, role labels 12.5px, body 13–14px. Use tabular numerals and sentence case.

## Layout

The header holds identity, views, global actions and the lamp. Below it, five gauges report counts with their denominators. Each opens the decision behind it. Never aggregate them into a score.

Configure is docked left from 1280px and slides over below. The inspector replaces it at 1280–1615px, and both fit from 1616px. Below 768px, use bottom navigation, the role list with its vertical supply channel, and a bottom sheet for details. Toolbars wrap and never scroll sideways.

## The map

Four engraved stages run left to right: orchestration, specialists, independent review, fallbacks. **Roles never move.** Changing a setting changes the dye, the gate and the reviewer, so two plans compare at a glance. Direct work sits beneath the orchestrator as the eighth author lane. Basin length follows effort.

- **Gates** stand at the entrance of each author basin. Closing one opens the simulator with Primary unavailable. It picks a matching sample unless the user typed a task, and keeps the other scenario flags.
- **Bypass canals** leave upstream of the gate, run under the reviewer and stay dry until a fallback runs.
- **A simulation** drains every canal outside the traced task. Text never fades: inactive names move from ink to ink2, which stays above 4.5:1. The drained primary says why, and the filled fallback says Active replacement.
- **Excluded roles** keep their carved, dry lane, with a shut gate and "No route".

The review matrix shows each author family and the basins its work drains into, with its real status: independent, same-family, blocked or none. Reviewers cannot be pinned, so nothing there suggests it.

## Start and Export

Start writes the product name as one canal. Each owned family adds its dye to the stream. Export ends in one outlet: open when the bundle is deployable, shut with water held back while a critical warning remains. A draft stays downloadable, with each remedy one click away above the files.

## Rendering

`src/hydraulic/` owns every browser and graphics call. `src/graph/` stays pure and provides IDs, nodes and edges.

| File | Role |
| --- | --- |
| `geometry.ts` | Shapes, node boxes and where the dye goes. Pure and tested |
| `relief.ts` | WebGL2 and Canvas2D renderers, animation loop, context loss |
| `HydraulicCanvas.tsx` | React wrapper and SVG renderer |
| `StartWordmark.tsx`, `ExportGate.tsx`, `SupplyRail.tsx` | The three other tables |

Real buttons and SVG paths lie over the relief in the same coordinates. The relief is decorative and hidden from assistive technology.

- WebGL2 with the default power preference, then Canvas2D, then SVG. A lost context falls back to Canvas2D until the browser restores it.
- The distance field is computed once per layout. Frames run only while dye settles, a layout changes, a simulation plays or the pointer crosses water. Then rendering stops. Hidden tabs and hidden views never draw.
- Slow frames lower the resolution before they slow the interface.
- Reduced motion, including a change while the page is open, draws still frames without caustics, ripples or transitions.

## Interaction and trust

Show the example label until the first edit or dismissal. Keep undo available across presets and reset. During a simulation, the inspector separates the planned primary, the active author and the reviewing model. Explain routing choices, exclusions and editorial confidence in context. Confirm a training opt-out only after the user changed the provider setting. Ask for access type only, and keep credentials out of the interface. Identify simulations as local previews.
