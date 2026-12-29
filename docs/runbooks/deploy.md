---
type: runbook
description: Read when deploying Foundry's web app and backend, or changing deploy.yml or the deploy scripts.
version: 3.1.0
---

# Deploy

The [Deploy trigger](../../.github/workflows/deploy.yml) excludes pushes confined to designs, documentation and root Markdown. PR checks still run. See the [factory runbook](https://github.com/AppElent/developer-home/blob/main/RUNBOOK.md) for merge authority.

Shipping changes deploy to staging, production and then the preview app.
Environment values and their routing are in [environment](environment.md); PR
previews are in `.github/workflows/preview.yml`.

## Project facts

| Fact | Value |
| --- | --- |
| Workflow | `.github/workflows/deploy.yml`: shipping push to `main` → `checks` → `staging` → `production` → `mobile-preview` ([mobile releases](mobile-releases.md#automatic-ota-updates)). Each web target runs `.github/workflows/deploy-web.yml`. **Actions → Deploy → Run workflow** redeploys `main` the same way; any other ref fails at `Guard ref` |
| Stale runs | Only the newest push run deploys. A first attempt whose commit has a newer push run of `deploy.yml` skips with a warning at `Guard superseded`; a docs-only push starts no run, so it never supersedes the code before it. A re-run of an older run fails at `Guard stale re-run` and deploys nothing; re-running the newest run, also after docs-only commits, passes. Both guards list `deploy.yml`'s runs, so the callers and jobs need `actions: read` (APP-1850) |
| Rolling back | Revert the change on `main` and let that merge deploy. Never re-run an older Deploy run to roll back, and never re-run one from before APP-1850 at all: a re-run uses its own commit's workflow file, whose `Guard superseded` does not run again on **Re-run failed jobs**, so it still deploys its older commit |
| Smoke check | After each Worker deploy, `<url>/version` must serve the run's commit (retried for a minute), and `/` must answer. Production runs only after staging's smoke check passed |
| Version | `GET /version` returns `version` (`expo.version` in `apps/mobile/app.json`, the one version for web and mobile), `commit`, `environment`, `release` and `builtAt`. Answered by the Worker before the app, uncached |
| Checks | The `checks` job calls `ci.yml` through `workflow_call`, the same suite as pull requests. It gets no secrets, so its build uploads no source maps |
| Workers (`wrangler.jsonc`) | `foundry` (production), `foundry-staging` (Wrangler env `staging`, custom domain `foundry-stg.appelent.nl`), `foundry-dev` (manual `deploy:dev` only), `foundry-pr-<n>` (Wrangler env `pr`) |
| Convex | Production: `fine-akita-444`. Staging: `fearless-mouse-671` (prod-type deployment `staging` in the same project), picked by its `prod:` key, `convex-staging-deploy-key` in Infisical `prod` |
| Auth | Staging uses the production Clerk instance (Infisical `prod`), which accepts only `appelent.nl` hosts, so staging needs its custom domain rather than `workers.dev` |
| Credentials | GitHub Environments `staging` and `production`, written by `pnpm env:apply <environment> --only github`. The `Check environment` step checks the `prod:` key prefix and every GitHub-routed name before anything ships |
| Deploy key scope | Each Environment's `CONVEX_DEPLOY_KEY` needs at least `deployment:deploy`, `deployment:functions:runInternalQueries` and `deployment:functions:runInternalMutations`, because **Run migrations** calls the internal `migrations:status` and `migrations:runAll` (APP-1875). A key limited to `deployment:deploy` pushes the functions, then fails that step before the Worker deploy |
| Build | Both targets run `pnpm build:packages`, then `convex deploy --cmd` with `pnpm build`. `CLOUDFLARE_ENV` (`staging`, or empty for production) picks the Worker at build time; the `Guard Worker name` step compares `dist/server/wrangler.json` with the expected Worker |
| Sentry | Release `foundry@<version>+<short sha>` (or `SENTRY_RELEASE`) for the client, the Worker and the source maps. The client reads `VITE_SENTRY_ENVIRONMENT` (`staging` or `production`); the Worker reads its Wrangler var `environment_name` |
| Migrations | `convex/migrations.ts` lists the backfills (`@convex-dev/migrations`). The **Run migrations** step runs them on staging and production after `convex deploy` and before the Worker, and **Convex dev** runs them on shared dev; the run summary lists each one. `pnpm deploy:staging` / `deploy:production` skip it, so the next CI deploy finishes the backfill |
| Mobile | The installed preview app (EAS `preview`) stays on the production backend; staging web does not change what it sees |
| By hand | `pnpm deploy:staging` / `pnpm deploy:production` run the same steps through `env.mjs exec <environment> --only github`, with the values read from Infisical |

No seed runs on deploy: fresh databases need no exercise seeding.

## Production Convex drift

Production deploys on each shipping merge, but a failed or skipped production job can
leave a merged Convex change undeployed while installed apps already call it (on
12 Nov 2026, before the chain, food logging in TestFlight build 27 failed against
a production deployment 11 commits behind `main`).
[`scripts/convex-drift.mjs`](../../scripts/convex-drift.mjs) finds the commit of the
last successful GitHub deployment to the `production` Environment and lists the
commits after it that change `convex/` or `packages/core/` (tests excluded;
lockfile-only dependency bumps are not counted). A commit whose Convex files
already match the deployed commit is not counted, and neither is a branch's
merge of `main` that production has already deployed or moved past, unless the
merge adds Convex changes of its own. It reads deployment records only, never
production secrets.

| Where | What happens |
| --- | --- |
| `.github/workflows/convex-drift.yml` | Runs after every Deploy run and daily, at 07:00 UTC at the earliest: GitHub often starts it [many hours late](mobile-releases.md#late-scheduled-runs). Undeployed Convex commits younger than 24 hours raise a warning; older ones fail the run, and GitHub emails the failed scheduled run |
| `pnpm convex:drift` | The same check from a checkout (needs `gh auth login`); `--target <ref>` compares another ref, `--deployed <sha>` a given commit |
| Mobile release scripts | Refuse to build or publish when this checkout has Convex changes production lacks; see [mobile releases](mobile-releases.md#production-convex-first) |
| Mobile Build (`preview-internal`) | The **Production Convex** job in `eas-local-build.yml` stops the CI build the same way; see [CI builds](mobile-releases.md#ci-builds) |

When it flags drift, find out why the production job failed, fix it, and run
**Actions → Deploy → Run workflow** on `main`. The check never deploys. A
`pnpm deploy:production` run from a laptop records no GitHub deployment, so the
check keeps reporting drift until the next workflow run. The daily production
app update records no deployment either (`deployment: false`).

## Shared dev deployment

`colorless-sturgeon-704` is shared by every worktree in the default `none` backend
mode, and any `convex dev --once` from a branch overwrites it with that branch's
functions.

CI keeps it on `main`: **Convex dev** (`.github/workflows/convex-dev.yml`) pushes
`main`'s functions to it after every merge that changes `convex/`, `packages/core/`,
or the install (`package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`). It runs in
the `dev` GitHub Environment (deployment branch `main` only) with a Convex **dev**
deploy key as `CONVEX_DEPLOY_KEY`, from Infisical `dev` `convex-deploy-key`, written
by `pnpm env:apply dev --only github`. It is its own workflow in concurrency group
`deploy-dev`, so it never waits on, blocks, or cancels the staging or production
deploy, and a failed dev push leaves those untouched. It fails before installing
anything when the key is missing or not a `dev:` key. The key never lands in
`local`: a deploy key in `.env.local` makes the local Convex guard deny every
Convex command.

A manual push is only the fallback for a failed or missing run. Whoever merges a
pull request that changes the backend checks the **Convex dev** run; when it
failed, rerun it with **Actions → Convex dev → Run workflow** on `main`, or push
`main` from a checkout at the new `origin/main`. A failed run can also mean a branch
left data on shared dev that `main`'s schema rejects; fix that data or that branch,
not `main`:

```sh
pnpm convex:push-dev   # or pnpm deploy:dev to refresh foundry-dev too
```

`convex:push-dev` names dev itself, blanks any deploy key, and puts `.env.local`
back afterwards, so it cannot reach production and leaves a worktree's isolated
backend selected. Work that pushes a branch's functions to shared dev puts `main`
back when it is done, or uses an
[isolated backend](worktree-setup.md#isolated-backends) instead.

On 25 Nov 2026 dev missed two merged training changes (APP-926): the push was
written as Eric's step, and the factory merges that day never ran it; CI has
pushed it since APP-1125. An
`ArgumentValidationError: Object contains extra field …` from dev for a field `main`
accepts means dev is behind; to compare a function's arguments, run
`CONVEX_DEPLOY_KEY= CONVEX_DEPLOYMENT_TOKEN= CONVEX_DEPLOYMENT=dev:colorless-sturgeon-704 pnpm exec convex function-spec`
(blank, not unset, so a worktree's own key in `.env.local` does not take over).

## Verify

- The Deploy run shows `staging`, then `production`, both with a green smoke check.
- `curl https://foundry.appelent.nl/version` returns the merged commit, and
  Sentry's latest `foundry` release matches its `release`.
- A manual run from a branch other than `main` fails at `Guard ref`.
- **Re-run all jobs** on an older Deploy run fails at `Guard stale re-run` in `staging`;
  a re-run of the newest run passes it.
- The next Convex drift run is green.
- A backend merge's **Convex dev** run is green, and its summary ("Functions on
  dev") lists a function that merge added. A dispatch from another branch fails at
  `Guard ref`; without a `dev:` key in the Environment, at `Check dev key`.

## Troubleshooting

- `Production Convex lacks … Convex commit(s)`: run the production Deploy on `main`.
  `Could not compare production Convex`: `gh` is not signed in, or has no
  `deployments: read` on the repository. A production run whose Worker step failed
  counts as not deployed even if its Convex step succeeded; the next green run clears it.
- `CONVEX_DEPLOY_KEY … is missing or not a prod: key`: the Environment has no key of
  its own, or inherited a repository-level one. Run `pnpm env:apply <environment> --only github`.
- `You do not have permission to perform this operation (deployment:functions:runInternalQueries)`
  in **Run migrations**: that Environment's deploy key lacks the [scope](#project-facts) it
  needs. The owner creates a key with that scope on the deployment in the Convex dashboard
  and enters it in Infisical `prod` (`convex-deploy-key`, or `convex-staging-deploy-key`
  for staging); the agent runs `pnpm env:apply <environment> --only github`, then the
  Deploy again for the newest commit on `main`. Revoke the old key once that run is green.
- `This run deploys …, but main has the newer commit … with its own run #…`: a re-run of an
  older Deploy run. Re-run the named newest run, or **Run workflow** on `main`. To roll back,
  revert on `main`. `Could not list the runs of deploy.yml`: the job or its caller in
  `deploy.yml` lacks `actions: read`. `GitHub returned no push runs on main for deploy.yml`:
  freshness cannot be checked, so the re-run deploys nothing; **Run workflow** on `main`.
- `Built Worker is foundry, expected foundry-staging`: the build ran without
  `CLOUDFLARE_ENV=staging`.
- Sign-in fails on staging: the production Clerk instance does not accept the origin;
  check the custom domain is live on `foundry-stg.appelent.nl`.
