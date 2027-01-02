# Sluice

[![CI](https://github.com/Oradixx/sluice/actions/workflows/ci.yml/badge.svg)](https://github.com/Oradixx/sluice/actions/workflows/ci.yml)

[Sluice on GitHub Pages](https://oradixx.github.io/sluice/)

Sluice turns the AI subscriptions, API access and local models you already have into a routing plan for your coding agent. Follow a task from the orchestrator to a specialist, inspect who reviews the result, and see what happens when the primary route runs out of quota.

## Try a plan

1. On **Start**, check what you already have, then choose a goal and where the plan will run. Three typical setups can fill this in for you. The bar at the bottom shows your team as you go. **Build orchestration** opens it, and so do the tabs. Saved setups and shared links open in **Schematic**, where the chips above the table let you choose a preset, change any setting or add custom models. A custom model only needs a name, an access and a family.
2. Under **Limits**, set the budget and concurrency. **Balanced** sends light work such as bulk edits, well-scoped coding, research and writing to a cheaper model that is good enough, and keeps the strongest one for demanding work. When only a small difference in price separates two models, the better measured one wins, except for bulk edits. **Performance** uses the strongest models for light work too. **Free only** never pays per use. A team without any subscription then gets lighter models at a lower effort, so its small quotas last. A plan that needs a pay-per-use API from the start says so, and a pay-per-use backup always asks first. Sluice never leaves out an access because of its data policy. Secrets and personal data only go to access that never trains on them: confirm a training opt-out there, after you changed it in the provider settings.
3. Select a basin to compare alternatives, see exclusions or pin a route. **Reviews** shows who checks the work of each model family. Another family comes first. Without one, the same family reviews in a fresh context, and the plan asks you to check critical work yourself.
4. Select **Simulate a task**, describe a task, choose its type of work and try **Primary unavailable**, **Quota exhausted** or **Sensitive input**, which only uses the routes that the exported files clear for sensitive data. You can also close a gate on the table. Step through the route and check where payment approval is required. Only critical work (security, data loss, backups, concurrency or a public release) gets a review, unless you select **Review requested**. The exported file follows the same rules.
5. In **Export**, review the instructions, JSON and setup skill. A draft still has a blocker, such as a role without a model. Resolve it before installation, then follow the harness-specific steps and review the resulting diff.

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

After a build, this script opens every view from 320 to 1440 pixels wide in headless Chrome, with the longest lists. It fails on overlapping text, text over a canal, horizontal overflow, console errors and external requests. It needs a local Chrome, whose path you can set in `CHROME`, and saves screenshots if you name a directory.

```sh
node scripts/check-overlaps.mjs [directory]
```

[CATALOG.md](CATALOG.md) explains what gets into the catalog, how to add a plan or a model, and what was left out. Before a new catalog date, this script compares model IDs, prices and limits with [models.dev](https://models.dev).

```sh
node scripts/check-catalog.ts
```

The build produces a static site in `dist/`. Local builds use the origin root. GitHub Actions builds use the `/sluice/` base path.

## CI and deployment

CI installs dependencies, type-checks, tests and builds on Node 22 for pushes to `main` and pull requests. The Pages workflow tests, builds and publishes `dist/` on pushes to `main` and can also run manually from `main`.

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

The browser stores your selection and lamp choice in local storage. Task text stays in memory. A share link contains an encoded selection, including custom model IDs, in the URL fragment. Anyone with the link can read it. Keep secrets out of model IDs. Imported links lose opt-out confirmations, and every custom model in them counts as a paid remote model with an unknown policy. Links and setups from older versions still open. Settings that no longer exist are dropped, and never allow a cost, an access or a data use that the old plan refused. Undo restores your previous setup.

Some tools hold one sign-in, so a subscription and an API from the same provider look the same to them. Sluice warns about it, and the export asks the agent to stop before a switch. Cursor sends every request through its own servers, even for a local model. Some preview models have data terms of their own: Sluice says so and leaves the choice to you.

The simulator guesses the type of work, and whether it is critical, from English keywords, unless you set them. Your agent reads the routing table itself, so the two can differ. Catalog ratings are estimates. Check dates, provider policies and the dispatch mode before deploying. Manual routes require human action. The receiving harness controls execution and permissions after installation.

## Design

The table is cast plaster with carved canals, and each model family is a tracer dye. The river runs down the table, from the orchestrator through sluice gates to the specialists, then to reviewers from another family. Direct work has its own spillway beside the orchestrator. Dry canals show backups and excluded routes. HTML controls and SVG paths sit over a WebGL2 relief that falls back to Canvas2D and SVG. Narrow screens get the same river as a single vertical channel. See [DESIGN.md](DESIGN.md) for materials, dyes, breakpoints, rendering and interaction conventions.
