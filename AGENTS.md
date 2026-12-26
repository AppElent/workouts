# AGENTS.md

<!-- appelent-guidelines:start -->
Before implementing or reviewing code, read CODING_STANDARDS.md.
For UI work, also read DESIGN_SYSTEM.md. Follow their task-specific links.
<!-- appelent-guidelines:end -->

Foundry is a training and nutrition tracker (web, Convex, Expo phone app, shared `packages/core`). pnpm, always.

Before the task, read the matching project doc:

| When you are… | Read |
| --- | --- |
| Changing native code in `apps/mobile/` | [Mobile coding standards](apps/mobile/CODING_STANDARDS.md), and [its design system](apps/mobile/DESIGN_SYSTEM.md) for UI |
| Changing data ownership, saving, caching, Convex usage, or local-data migration | [Account data](docs/contracts/account-data.md) |
| Changing body measurements, historical readings, or their backfill | [Body history](docs/contracts/body-history.md) |
| Changing Training, Start activity, Strength Sessions, the set editor, Set Drafts, or strength references | [Training](docs/contracts/training.md) |
| Changing Run or Ride logging, Activity history, or endurance progress | [Endurance](docs/contracts/endurance.md) |
| Changing Log food, the Diary Entry editor, Servings, or One-off Entries | [Nutrition logging](docs/contracts/nutrition-logging.md) |
| Changing the Nutrition Diary, weekly review, Nutrition Goals, Capture Drafts, or diary corrections | [Nutrition diary](docs/contracts/nutrition-diary.md) |
| Changing the food library, Personal Foods, Recipes, Nutrition Estimates, Combos, or Personal Measures | [Nutrition foods](docs/contracts/nutrition-foods.md) |
| Changing Profile, settings, account actions, or sign-out | [Profile](docs/contracts/profile.md) |
| Changing the Apple Watch pairing, its device keys, or the `/watch/v1` routes | [Watch API](docs/contracts/watch-api.md) |
| Changing in-app Load or Clear test data | [Test data](docs/contracts/test-data.md) |
| Running checks, dev servers, or test login, or verifying a change | [Verification](docs/runbooks/verification.md), or the `verify` skill |
| Accepting a mobile change on an iPhone or simulator | [iOS acceptance](docs/runbooks/ios-acceptance.md) |
| Building a development client, shipping to TestFlight, or publishing an OTA update | [Mobile releases](docs/runbooks/mobile-releases.md) |
| Adding or changing an environment variable or secret | [Environment](docs/runbooks/environment.md) |
| Creating a worktree or its isolated Convex deployment | [Worktree setup](docs/runbooks/worktree-setup.md) |
| Deploying staging or production, or changing `deploy.yml`, the deploy scripts, or `wrangler.jsonc` | [Deploy](docs/runbooks/deploy.md) |
| Merging a pull request that changes `convex/` or `packages/core/` | [Shared dev deployment](docs/runbooks/deploy.md#shared-dev-deployment): CI's **Convex dev** run pushes `main` to dev; when it failed, rerun it or run `pnpm convex:push-dev` from the new `origin/main` |
| Changing error reporting, source maps, or the `*_SENTRY_*` variables | [Sentry](docs/runbooks/sentry.md) |
| Configuring Apple, Google, or Microsoft sign-in | [Social sign-in](docs/runbooks/social-sign-in.md) |
| Using or changing the Foundry MCP server | [MCP](docs/runbooks/mcp.md) |
| Creating or adopting a design study | [Design studies](docs/runbooks/design-studies.md) |
| Upgrading dependencies | The `upgrade-dependencies` skill, with [Foundry's upgrade facts](docs/runbooks/dependency-upgrades.md); never weaken or skip a test to make an upgrade pass — stop and report |
| Taking a pull request through review and CI | The `babysit-pr` skill |
| Reviewing the app, or capturing a review the user leads | The `review-app` skill |

`upgrade-dependencies` and `review-app` are toolkit skills from developer-home
[`toolkit/skills/`](https://github.com/AppElent/developer-home/tree/main/toolkit/skills), installed
globally with `npx skills add`. `babysit-pr` is not in the toolkit and is installed
only on Eric's Mac.

Domain terms: [GLOSSARY.md](GLOSSARY.md). Decisions: [`docs/adr/`](docs/adr/).
Adding, moving, or finding docs: [docs map](docs/README.md). Engineering skills read [docs/agents/](docs/agents/issue-tracker.md).

## Factory workflow

Follow the [factory runbook](https://github.com/AppElent/developer-home/blob/main/RUNBOOK.md) at `~/Developer/developer-home/RUNBOOK.md` for ownership, delivery, review and approvals.

Linear team `APP`, `app:foundry`. Use `<type>/app-123-short-slug`. Link the issue in the PR, explain the risk and match the `blast-radius:*` label. Attach UI evidence when relevant. Never read production secrets, run direct production deploys from the Mac, or approve manual production releases. Bounded, reviewed PR merges to `main` through CI follow `RUNBOOK.md`.
