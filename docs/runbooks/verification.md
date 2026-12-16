---
type: runbook
description: Read when running checks, dev servers, or test login for Foundry.
version: 2.6.0
---

# Verify Foundry

Binds the shared [verification contract](../standards/verification.md)
to Foundry targets and credentials.

## Checks

From the repository root, `pnpm verify` runs these commands in order and stops
at the first failure. None needs credentials. CI's `check` job runs
`pnpm verify`, then `pnpm build`, then the
[generated Convex files check](#generated-convex-files).

```sh
# verify:lint
pnpm check                                    # Biome and mobile folder structure
# verify:project
pnpm env:check                                # env manifest and .env.example
node scripts/check-project.mjs --strict       # package, CI and Wrangler metadata
pnpm --filter @foundry/core check:foods       # committed shipped-food files are current
# verify:types
pnpm typecheck                                # everything outside apps/ and packages/; Convex also with its own tsconfig
pnpm --filter @foundry/core typecheck         # core's scripts and tests, which its build skips
pnpm --filter @foundry/mobile typecheck
# verify:tests
pnpm test                                     # root Vitest; excludes mobile
pnpm --filter @foundry/mobile test            # mobile Jest
```

Run one group with `pnpm verify:lint`, `pnpm verify:project`,
`pnpm verify:types` or `pnpm verify:tests`, or any line on its own. Root
commands build `@foundry/core` first where they need its output. `pnpm verify`
does not run `pnpm build` (Vite, source-map stripping and the service worker);
run it when a change can affect bundling, plugins or SSR compilation. CI builds with
`VITE_SENTRY_ENVIRONMENT=ci` and no Sentry token, so no source maps upload.

`pnpm install` installs a lefthook pre-commit hook that runs
`biome check --staged`. Skip it with `git commit --no-verify` or `LEFTHOOK=0`;
CI still runs it through `pnpm verify`.

## Generated Convex files

The last step of CI's `check` job, **Check convex/_generated**, regenerates
`convex/_generated` and fails when the committed files differ: a Convex module was
added, renamed or removed, or the Convex CLI was upgraded, without committing the
result. It pushes to a throwaway local backend, so it needs no credentials.
`pnpm verify` does not run it.

To fix a failure, commit the regenerated files. Any `convex dev` push writes them;
so does applying the diff in the CI log. Without a deployment, in a worktree that
has **no `.env.local`** (with one, these commands reach the deployment it names),
run these one at a time:

```sh
pnpm build:packages
CONVEX_AGENT_MODE=anonymous pnpm exec convex dev --once   # creates the backend, then stops on a missing variable
CONVEX_AGENT_MODE=anonymous pnpm exec convex env set CLERK_JWT_ISSUER_DOMAIN https://example.clerk.accounts.dev
CONVEX_AGENT_MODE=anonymous pnpm exec convex env set MCP_RESOURCE_URLS none
CONVEX_AGENT_MODE=anonymous pnpm exec convex dev --once
```

They leave a git-ignored `.env.local` and `.convex/` in that worktree.

## Compatibility comment

The **Compatibility** workflow posts one comment per pull request and updates it
on each push. It compares the proposed merge with its base on
[five checks](../standards/baseline.md#compatibility-evidence). It is advisory:
CI's `check` stays the required status, and a pass authorizes no merge. Forks and
Dependabot pull requests get no comment.

It does not read the HTTP routes in `convex/http.ts` (including `/watch/v1`),
argument types, return shapes or MCP results. Review those by hand when a pull
request changes them. To run it locally, install two checkouts side by side, run
`pnpm build:packages` in each, then `node base/scripts/breaking.mjs base head`
from the folder that holds them.

## Backend and login

Runtime checks use the shared dev deployment unless the user asks for
[isolated worktree setup](worktree-setup.md). Confirm backend identity before
runtime writes: localhost and EAS profile names do not establish it.
The web test-login shortcut needs a Clerk test key and configured public test-user
variables. Use the documented test account on the verified target. Inspect variable
names without printing credentials. Missing credentials limit acceptance.

## Web

`pnpm dev:watch` runs Vite with continuous Convex sync. `pnpm dev` starts only
Vite; `pnpm dev:all` pushes once. `pnpm preview` builds development mode and runs
Wrangler. Routes are in `src/routes/`: those under `_app/` get the app chrome and
those under `_app/_authed/` need sign-in. Navigation comes from
`src/components/navItems.ts` and backend ownership from the called Convex module.

## Mobile

Use [mobile releases](mobile-releases.md) for a compatible development client.
To launch, sign in, drive and screenshot the app on an iOS simulator, use
`node scripts/run-mobile.mjs` ([mobile run](../standards/mobile-run.md)), the
same script every app uses. Lease a simulator with T3's `device_open` and pass its
command to `up --device <command>`. `up` starts Metro on port 8090 (or the next
free one) and stops when the bundle is not on the backend in `apps/mobile/.env.local`.
`down` stops Metro; then return the simulator with `device_close` (`shutdown: true`).
Expo Go does not supply this app's custom native modules.

Maestro smoke flows in `apps/mobile/.maestro/` drive the development client
through sign-in, the tabs, and an empty strength session (started, then discarded).
That flow first cancels any active session on the signed-in account, so a leftover
cannot block it; don't run it while someone is training on the shared test account.
Maestro cannot see a leased simulator, so it needs one in Xcode's own device set.
Install the CLI once (`brew install mobile-dev-inc/tap/maestro`), install and open
the app there with `pnpm devbuild:ios`, then run from `apps/mobile`:
`maestro --device <udid> test -e METRO_PORT=<port> .maestro` (`pnpm test:e2e`
uses one booted device and port 8090). Flows sign in with the pre-filled test
account, select controls by `testID` or English labels, and force English at
launch. Passing flows do not replace the device checks below.

In CI, the `e2e:ios` PR label (or a manual run of **Mobile E2E**) builds the
`development-simulator` profile with `eas build --local`, starts Metro with the
EAS `development` values, serves the client a stored copy of Metro's manifest
(computing one can outlast the client's 10 s limit there), waits for the booted
simulator to settle, and runs the `smoke` flows on an iOS simulator. The
JUnit report and Maestro logs are uploaded as the `maestro-*` artifact; a failed
run adds each failed flow's screenshot and view hierarchy, the simulator name and
runtime (`simulator.txt`), the Metro log, and the final screen.
It needs the `PREVIEW_EXPO_TOKEN` repository secret. With the optional
`PREVIEW_E2E_USER_EMAIL` variable and `PREVIEW_E2E_USER_PASSWORD` secret (a CI-only
`+clerk_test` user on the development Clerk instance, written by
`pnpm env:apply preview --only github`), the flows sign in as that user, so a
run cannot cancel a manual check's session on the shared test account; without
them the run warns and uses the shared account. The `maestro` job of every pull
request and manual run shares one concurrency group and queues, so two runs
never cancel each other's session. A push to a labeled PR cancels only its own
running build; a `maestro` job already queued for the older commit still runs.

Exercise English/Dutch, supported themes, Dynamic Type XL, native navigation,
keyboard/dismissal, safe areas, and affected gestures. For nutrition persistence
changes, verify readable cached history and an explicit unavailable-day state.
Physical haptics remain a device check.

Report results in the PR. Write a record under `docs/records/` only when a contract
or ADR cites the evidence; pending acceptance becomes a Linear issue.
The [iOS checklist](ios-acceptance.md) supplements affected
flow checks; its unchecked rows remain pending.
