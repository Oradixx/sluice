# Catalog

What Sluice knows about plans, APIs and models, how an entry gets in, and what was left out. Full check: January 1 and 2, 2027. The app links every page under **Catalog methodology & sources**.

The catalog holds 111 offers from 32 providers, and 42 models from 18 labs.

## What gets in

**An offer** needs all four:

1. A developer can sign up alone today, from most countries. A seat at work also counts when its data policy differs from the personal plan.
2. It runs an agent from a shell: through a documented headless command, a provider that OpenCode knows, or a local server. Its terms allow that tool.
3. An official page confirms the offer and its models. A missing price, quota or data policy is not guessed: the entry says that it is missing, and its confidence drops.
4. It changes the plan through its price, quota, data policy or tool, and serves at least one model of the catalog. Credit at list prices changes nothing, unless it comes with a coding agent of its own.

Sizes of one plan get an entry each only when the provider publishes their price and how they compare.

**A model** needs all three:

1. An offer of the catalog serves it under an exact ID.
2. At least one independent board measured it on code or agent work.
3. No newer model of the same lab, on the same offers, makes it useless.

Ratings come from independent boards, never from the lab that sells the model. Their confidence is low when few boards measured it, when they disagree, or when the measure is about a close version. When two models are as good for a role and only a small difference in price separates them, the one with the better confidence wins. Mechanical work still goes to the cheaper one.

## How a plan is counted

Most providers do not publish quotas that can be compared, so Sluice estimates them and says so.

- **Capacity** is 30 units per dollar of monthly price, or 20 units per dollar of usage when the provider publishes how much API value a plan includes.
- **Drain** is the API price of a model, three parts input and one part output, times ten.
- **Rates** correct the drain when a provider publishes a limit per model. A rate of 0.25 means that the plan includes four times more of that model.

Some plans can go on at the user's expense once they run out. Their entry says how (`overflow`) and where to check it, and the setup skill shows that line to the user. An entry also says when a model needs a setting that is off by default (`modelConditions`): the plan then shows a warning.

Each subscription, free tier or API account is one quota. A gateway resells several labs through its own servers, so a plan that runs out of one gateway skips all of it, and the exported rules name what depends on it.

## Why one entry per offer

Three designs were compared:

| Design | Verdict |
| --- | --- |
| Extend the first tables | Rejected. Each offer touched an access, a provider and one line per harness, so adding one could break an export without an error. |
| Import models.dev when the app is built | Rejected. It lists prices and IDs for more than 300 providers, but no plan, quota, terms or ratings. The picker would be huge and mostly unverified. It is used as a check instead. |
| **One entry per offer, and derive the rest** | Chosen. Pickers, harness rules, commands, quotas and exports all come from [`offers.ts`](src/catalog/offers.ts). |

In the pickers, 25 usual offers stay in sight. The others are behind one button that names their providers, and in the search.

## Add or change an entry

1. Read the official pages: price, limits, model list, data policy, headless command.
2. Add the offer to its provider in [`offers.ts`](src/catalog/offers.ts), with its sources. Use `sizes()` for several sizes of one plan, and set the provider's `checked` date. For an agent that Sluice cannot run yet, add its command to [`tools.ts`](src/catalog/tools.ts). Nothing else needs an entry.
3. Add a new model to [`models.ts`](src/catalog/models.ts), and a new lab to [`families.ts`](src/catalog/families.ts).
4. Never rename or remove an ID: links and saved plans hold it. Mark an old model with `supersededBy`.
5. Run the checks:

```sh
npm test
node scripts/check-catalog.ts
```

The tests refuse an entry without a source, without a date, with a repeated ID, with an unknown model, or with a bigger size that holds less. The script compares every OpenCode ID, price, context and effort with models.dev. It fails when a provider or a model ID no longer exists, and prints the other differences as pages to read again. It cannot check the offers that only run through their own agent (Amp, Command Code, Droid, Grok Build, Kiro, Vibe). The effort levels of Droid are in a test, copied from its model page.

Read everything again every 90 days, then move `CATALOG_DATE`. A test fails when a provider's date falls more than 90 days behind it.

## Offers left out

**Cannot run an agent from a shell, or not with a chosen model**

| Offer | Why |
| --- | --- |
| ChatGPT Free and Go | Codex runs in the desktop app only |
| [Claude Free](https://claude.com/pricing) | No Claude Code |
| [Copilot Free and Student](https://docs.github.com/en/copilot/get-started/plans) | Copilot picks the model |
| [Command Code Go](https://commandcode.ai/docs/plans/go) | Its terms only allow Command Code itself, not scripts or other agents. The larger plans are in |
| Muse Code subscription | No US price found, and its headless command has no documented model option |
| Devin and Windsurf | No model list or quota per plan |
| Jules, Replit, GitLab Duo, Warp, Zed, Augment, Trae, Qoder, Freebuff | Runs in an editor or a cloud only, or no price, command or model list could be confirmed |

**Ended, closed or not for everyone**

| Offer | Why |
| --- | --- |
| [Claude Max 20x](https://claude.com/pricing) | Replaced by Claude Ultra |
| Gemini CLI free tier | Ended on June 18, 2026 |
| Qwen Code free sign-in | Ended on April 15, 2026 |
| [GitHub Models](https://docs.github.com/en/github-models) | Ended on July 30, 2026 |
| [Umans Code plans](https://app.umans.ai/offers/code/docs) | Ended on August 1, 2026. Credits remain, at list prices |
| [Inception Mercury](https://docs.inceptionlabs.ai/support/wind-down) | Ended on December 28, 2026 |
| Junie Lite | Ended on December 31, 2026 |
| [ClinePass](https://docs.cline.bot/joining-replit.md) | Ends on January 15, 2027 |
| [Cerebras Code](https://www.cerebras.ai/code) | Sold out |
| [Fire Pass](https://docs.fireworks.ai/firepass.md) | Closed to new subscribers. Fireworks Nexus is in |
| [Alibaba Coding Plan](https://www.alibabacloud.com/help/en/model-studio/coding-plan) | No new purchase since March 20, 2026 |
| Grok 5 | Enterprise beta |
| Tencent, BytePlus and Volcengine plans | Sold in China only, or pages that could not be confirmed |

**Not enough published**

| Offer | Why |
| --- | --- |
| Alibaba Token Plan | No price found, and OpenCode is not among its allowed tools |
| [ZenMux Builder Plan](https://docs.zenmux.ai/guide/subscription) | Its models rotate, and only its app lists them |
| [Abacus.AI](https://abacus.ai/pricing) | Nothing public says what a credit buys, or which model IDs its command line accepts |
| NaN | No public page with the price of a plan |
| Mistral Vibe Free | Models not listed |
| Gemini for teams | Antigravity limits of a seat not studied |

**Changes nothing for the plan**

| Offer | Why |
| --- | --- |
| Google AI Plus | Same models as the free tier, and limits not published |
| Kiro Free | Old models only |
| Mistral Vibe Team, OpenCode Go Teams, Fireworks Nexus Team, Command Code Team Pro, Kimchi Teams | Same data policy as the personal plan |
| Copilot Enterprise, Claude Enterprise | Sold by a sales team |
| [Standard Compute](https://standardcompute.com/pricing) | Credit at list prices, without an agent of its own |
| [Featherless](https://featherless.ai/pricing), [Venice](https://venice.ai/pricing) | Their subscriptions are for chat. Agents pay per use |
| Together, DeepInfra, Chutes, Wafer, Baseten, SambaNova, Novita, Nebius, NVIDIA, Hugging Face, Cloudflare, Groq, Cerebras API, Fireworks platform and other hosts that only bill per use | Same open models as the gateways, without a plan. Use a gateway, or add a custom model |
| Requesty, Poe, pay-as-you-go on Kilo, Ollama, Charm Hyper, LLM Gateway and Command Code | Same models and price as OpenRouter, Vercel AI Gateway or OpenCode Zen |
| OpenRouter free models | 50 requests a day |
| Amazon Bedrock, Azure, Vertex AI | Model IDs, regions and quotas depend on each account |

## Models left out

| Model | Why |
| --- | --- |
| [Gemini 4 Argon](https://ai.google.dev/gemini-api/docs/deprecations) | Retired on December 15, 2026. Google answers with Gemini 4 Carbon |
| Claude 5.5 and older on gateways | The newer one costs the same there |
| Muse Spark 1.3, Muse Spark Open, MAI Code 2 Flash and 2.1, Inkling 2, Nemotron 3.5, ERNIE 5.5 Flash, older Ling | Weaker on agent work than a kept model of the same price or lab, or not measured on it |
| Arrow 2.5, INTELLECT-4, Ember-1 | No independent measure found on code or agent work |
| Fugu | Calls models of other labs, so it cannot count as one family in a review |
| gpt-oss, Gemma, Nemotron, Devstral and GLM 4.7 Flash on your machine | Near zero on the agent boards |
| Muse contributor models | Only in Muse Code |

Any of them can be added as a custom model, with your own ratings.

## Known gaps

- **Capacities are estimates.** Some providers publish what a plan is worth at API prices, such as OpenCode Go, Command Code, DevPass and Amp. The others are counted from their price. Fireworks Nexus publishes how its sizes compare, not the size of the first one.
- **Prices.** ChatGPT Business is known in euros only. MiniMax Scale comes from third-party trackers.
- **Data policies.** "Unknown" means that no clear page was found, not that the provider trains on your data. X Subscription has a training setting, but no page says whether it covers Grok Build.
- **Sensitive data on Command Code.** Only `CMD_ZDR=1` refuses the hosts that keep data. It holds for one session, and some models then fail or cost more, so the exported command does not set it and this access is never cleared.
- **Paid overflow** was checked for the plans added in January 2027. Claude, ChatGPT, GitHub Copilot, Google AI and Mistral Vibe are still to check. Charm Hyper and MiMo publish nothing clear about it.
- **Kiro** includes newer Claude models, but no public page gives their command-line IDs.
- **Writing ratings** are the weakest: the boards for prose refuse automated reading, so they rest on general text results.
- **Task costs** of the newest models are derived from one agent board. They rank models, and no page or export quotes them.
- **Ling 3.3 Flash** came out on December 26, 2026. One board measured it, and one provider of the catalog serves it.
- **Hy4.1 Flash** is rated on measures of Hy4 Flash, and **Mistral 5 Nano** on few boards. Both are marked as low confidence.
- **Gemini 4 Carbon on OpenCode Go** is still listed as `gemini-4-argon`. That it answers as Carbon comes from Google's redirect, not from OpenCode.
