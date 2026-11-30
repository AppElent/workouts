---
type: runbook
description: Read when changing Sentry coverage, project bindings, or source-map uploads.
version: 1.1.0
---

# Foundry Sentry operations

Apply the shared [Sentry standard](../standards/sentry-monitoring.md) for instrumentation,
privacy, local suppression, artifacts, feedback, and per-surface acceptance.

## Project bindings

All surfaces target `appelent/foundry` (project ID `4512164168663040`) by default.
The `app` tags are `foundry-mobile`, `foundry-web`, `foundry-web-server`, and
`foundry-convex`. This shared project groups the product's web/native/backend failures.
`env.manifest.ts` owns variables and destinations; [environment routing](environment.md)
owns Infisical/EAS/CI setup. Installed SDK versions live in package/lockfiles.

| Surface | Selected behavior |
| --- | --- |
| Browser/Worker | Navigation/request traces; React/route failures; Convex call failures as function and error class only; Worker SSR 5xx fallback. Git SHA or SENTRY_RELEASE aligns web/Worker/maps. Sentry environment is the built Wrangler environment's `environment_name` (CI overrides with `VITE_SENTRY_ENVIRONMENT`), shared by both bundles. |
| Mobile | Navigation/app-start/network traces, frame/stall measurements, Hermes/native profiling, Convex call failures as function and error class only, masked replay, shake-to-report. Sentry environment follows EAS Update channel, with development/production fallback. |
| Convex | Production reports its own failed crons and scheduled jobs (`convex/jobFailures.ts`, see [Production](#production)); the free-plan log forwarder serves manual runs. |

| Signal | Foundry sampling |
| --- | --- |
| Errors | SDK default, 100% |
| Transactions | 20% production; 100% other release environments |
| Mobile profiles | 25% of sampled transactions |
| Replay | 5% sessions; 100% error sessions |
| Logs | Explicit structural failure logs; no console ingestion |

Local browser/Worker previews and native development bundles disable delivery.
Clerk supplies only the opaque account ID, cleared on sign-out/unmount. Workout
and nutrition values stay out of telemetry. Apply shared redaction/masking rules.

Web Account and mobile Profile expose Report a problem. Mobile also uses shake.
Feedback is English/Dutch with no name/email fields and optional user-selected
images; native Take screenshot uses Sentry's hide/capture/preview flow. Route/screen
context uses templates without record IDs. Automatic error screenshots, view
hierarchies, and OS screenshot listeners remain disabled. Feedback confirmation
does not prove delivery; attachments are separate from replay masking.

## Build and upload

The manifest routes `sentry-dsn` and `sentry-auth-token`; EAS and GitHub builds use
the private upload token. The Expo plugin targets `appelent/foundry`. Before a
provider apply, inspect `pnpm env:plan preview --only eas`; apply through the
existing environment workflow. Its EAS integration needs the repo-local eas-cli.

Use `pnpm build` for deployable web artifacts: hidden client/server maps upload
when the token is supplied, upload failure fails the build, and the subsequent
service-worker step removes public client maps. A build without a token skips
uploads; it does not verify symbolication. Worker maps remain local.

For local native development without upload credentials, set
`SENTRY_DISABLE_AUTO_UPLOAD=true`. Release builds follow [mobile releases](mobile-releases.md).
For OTA, run from the repository root:

```sh
pnpm mobile:update:preview --platform ios
# Production only when publishing to production is intended:
pnpm mobile:update:production --platform ios
```

The wrapper uploads the exported `dist` after publishing; production refuses
to publish without the upload token. EAS build secrets do not populate the
local shell; `env:exec` supplies the token from Infisical to the command only.
After a successful publish but failed upload, keep `dist` and retry with
`--upload-only` (`pnpm mobile:update:preview --upload-only`), or directly:

```sh
SENTRY_ORG=appelent SENTRY_PROJECT=foundry pnpm exec sentry-expo-upload-sourcemaps dist
```

Direct `eas update` bypasses the guard. Align plugin/build/runtime targets when
overriding the DSN. Native dependency changes require a compatible new binary.

## Convex forwarder

For local or ad-hoc runs (dev or preview deployments), from the root, with CLI authentication or a private deployment-scoped key:

```sh
pnpm sentry:convex --prod
pnpm sentry:convex --deployment <verified-development-deployment>
```

Select only one reader per deployment. `--prod` labels production; set
`SENTRY_ENVIRONMENT=preview` for previews. The reader restarts with backoff up
to 60 s, replays 100 entries, and deduplicates stable event IDs. It exits
non-zero after a Convex auth error or five failed starts in a row, so the
supervisor sees the failure. The DSN comes from `SENTRY_CONVEX_DSN`, else the
`sentryDsn` value `pnpm env:apply local` wrote. Long downtime/high volume can
exceed history; delivery has no durable queue. It supplies neither backend
performance/distributed traces nor authenticated-user attribution.

### Production

Since 30 Nov 2026 the deployment reports its own failed crons and scheduled
jobs (APP-1032); the incident inbox on Eric's Mac that forwarded production
failures is off. `convex/jobFailures.ts` runs every cron's target through
`jobFailures.runCron`, which makes each run a scheduled job. Its hourly
`report` cron reads the jobs created since its last run from
`_scheduled_functions` and watches each one that has not succeeded
(`jobFailureWatch`, cursor in `jobFailureCursor`) until it succeeds or its
failure reaches this app's Sentry project, so a job scheduled weeks ahead or a
delivery Sentry refused is still reported. Tag `app=foundry-convex`, `func` = the
function, `environment=production`, one Sentry issue per failing function. It
sends the function name and a built-in error class (else `Error`): never the
message or stack
(Convex puts argument keys, IDs and values in it) or arguments; the full error
stays in the Convex dashboard. The
first run reads every retained job, so jobs queued before the change are
watched too, but sends no failure older than itself. A failure
of `runCron` or `report` itself shows only in the Convex dashboard's logs. The
Maintainer's hourly incident check files new Sentry issues in Linear.

- Variable: `SENTRY_DSN` on `fine-akita-444` (production; the staging web's own `fearless-mouse-671` stays without it, so a staging failure is never sent as production), the same public value
  as `VITE_SENTRY_DSN`. Without it `report` sends nothing. Set it alone with
  `npx convex env set --prod SENTRY_DSN '<dsn>'`; `env.manifest.ts` routes
  Infisical `sentry-dsn` there for `pnpm env:apply production --only convex`.
- A new cron goes through `internal.jobFailures.runCron` with
  `viaScheduler(target, args)`; `convex/jobFailures.test.ts` fails otherwise.
- Failures of queries, mutations and actions a client calls are reported by
  the client (APP-1053), also when the UI catches and only shows them (a
  form's error state): both apps' `instrumentConvexClient` runs the
  `ConvexReactClient` through `reportConvexCallFailures` (`@foundry/core`),
  which `useMutation` and `useAction` call through, and which also watches
  `watchQuery`, the path `useQuery`, `useQueries` (the phone's query cache)
  and `useQuery_experimental` read: a failed query result is reported once
  (the client remembers it by function and error text, which carries the
  result's request ID), and the reported error is the one rethrown on later
  reads, so an error boundary does not send it again. The event has the same
  shape as a scheduled job: type `ConvexCallFailed`, value
  `<function>: <error class> (message withheld)`, tags `func` and `func_type`
  (`query`, `mutation`, `action`), one Sentry issue per function, plus the
  client-side stack. It is sent under the client's own tag (`foundry-web`,
  `foundry-mobile`), never `foundry-convex`. An expected `ConvexError` (a
  refusal) is left out, also when an error boundary or another caller passes
  it to `reportError`, and so is an action the client rejects because its
  connection dropped. The error counts as reported, so an error boundary or the
  unhandled-rejection handler does not send it again with its message.

Do not run `pnpm sentry:convex` against production: Sentry would get each
scheduled failure twice.

If adopting managed Convex reporting, stop the corresponding reader to avoid
duplicate ingestion. Verify plan support and per-deployment behavior using the
shared guide before migration.

## Mobile compatibility

Foundry deliberately selects Sentry 8 for Expo support and shake-to-report.
Only `@sentry/react-native` is excluded from Expo's dependency recommendation
check. Reassess this exception during SDK upgrades; retain types/tests/export
and native-build checks. `@sentry/cli` is an explicit mobile dev dependency for
predictable pnpm resolution; keep it compatible with the installed SDK.

Outstanding deployment acceptance: [#108](https://github.com/AppElent/workouts/issues/108).
