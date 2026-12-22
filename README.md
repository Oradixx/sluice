# Sluice

[![CI](https://github.com/Oradixx/sluice/actions/workflows/ci.yml/badge.svg)](https://github.com/Oradixx/sluice/actions/workflows/ci.yml)

[Sluice on GitHub Pages](https://oradixx.github.io/sluice/)

Sluice turns the AI subscriptions, API access and local models you already have into a routing plan for your coding agent. Follow a task from the orchestrator to a specialist, inspect who reviews the result, and see what happens when the primary route runs out of quota.

## Try a plan

1. On **Start**, choose a goal, check your access and select **Build orchestration**. You can also explore the example. Saved setups and shared links open in **Schematic**, where you can choose a preset or add custom models.
2. Set privacy, budget and concurrency limits. Except with the Performance budget, light work such as bulk edits, well-scoped coding, research and writing goes to a cheaper model that is good enough. Demanding work keeps the strongest one. Confirm training opt-outs only after changing the corresponding provider settings.
3. Inspect a role to compare alternatives, see exclusions or pin a route. The review matrix shows which model families can review each other independently.
4. Open **Task simulator** and try **Primary unavailable**, **Quota exhausted** or **Sensitive input**. You can also close a gate on the schematic. Step through the route and check where payment approval is required.
5. In **Export**, review the instructions, JSON and setup skill. Draft bundles include unresolved blockers. Resolve them before installation, then follow the harness-specific steps and review the resulting diff.

## Run locally

Use a current Node.js LTS release and npm.

```sh
npm ci
npm run dev
```

```sh
npm run typecheck
npm test
npm run lint
npm run build
npm run preview
```

The build produces a static site in `dist/`. Local builds use the origin root. GitHub Actions builds use the `/sluice/` base path.

## CI and deployment

CI installs dependencies, type-checks, tests and builds on Node 22 for pushes to `main` and pull requests. The Pages workflow builds and publishes `dist/` on pushes to `main` and can also run manually from `main`.

## Architecture

| Layer | Responsibility |
| --- | --- |
| [Catalog](src/catalog/) | Versioned model facts, capability ratings, sources, plans and harness support |
| [Engine](src/engine/) | Eligibility, scoring, assignments, independent review, fallbacks and diagnostics |
| [Simulator](src/simulator/) | Local task classification and scenario-based routing through a plan |
| [Graph](src/graph/) | Shared node IDs and geometry for the schematic, trace and inspector |
| [State](src/state/) | Schema validation, local persistence and share-link import |
| [Exporters](src/exporters/) | Harness instructions, setup skill, JSON and ZIP generation |
| [Hydraulic view](src/hydraulic/) | Table geometry, dyes, lighting and the relief renderers |
| [React workspace](src/App.tsx) | Selection history, live plan, simulator and export views |

## Privacy and trust

Planning and simulation run in the browser. Sluice makes no model calls, collects no API keys and serves its fonts locally. The page policy blocks network connections through `connect-src`, form submissions and base URL changes. Following a catalog source opens an external site.

The browser stores your selection and lamp choice in local storage. Task text stays in memory. A share link contains an encoded selection, including custom model IDs, in the URL fragment. Anyone with the link can read it. Keep secrets out of model IDs. Imported links lose opt-out confirmations and custom local or no-training assurances. Undo restores your previous setup.

Catalog ratings are estimates. Check dates, provider policies and the dispatch mode before deploying. Manual routes require human action. The receiving harness controls execution and permissions after installation.

## Design

The table is cast plaster with carved canals, and each model family is a tracer dye. Water runs from the orchestrator through sluice gates to authors, then to reviewers from another family. Dry canals show fallbacks and excluded routes. HTML controls and SVG paths sit over a WebGL2 relief that falls back to Canvas2D and SVG. Narrow screens start in list view. See [DESIGN.md](DESIGN.md) for materials, dyes, breakpoints, rendering and interaction conventions.
