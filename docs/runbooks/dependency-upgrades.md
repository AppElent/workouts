---
type: runbook
description: Read when upgrading dependencies.
version: 1.2.0
---

# Dependency upgrades

Use the installed `upgrade-dependencies` skill; if it is unavailable, say so and
apply its constraints by hand. Routine upgrades stay within current majors; report
major migrations for discussion.

Find candidates with `pnpm outdated`. Root changes pass the root gates in
[verification](verification.md). Mobile changes also need the Expo upgrade
guidance, mobile typecheck and Jest, `expo install --check`, an export, and a
compatible native build per [mobile releases](mobile-releases.md).

Report versions, compatibility changes, failures, and untested browser/device paths.

## Dependabot

[`.github/dependabot.yml`](../../.github/dependabot.yml) opens monthly grouped
minor/patch PRs (an exception in `CODING_STANDARDS.md`) and monthly GitHub Actions PRs; security updates are separate.
Version updates skip majors, Expo SDK-aligned packages, and patched
`convex-helpers` (security updates still cover them);
upgrade those with the skill above. Its cooldown must stay at or above
`minimumReleaseAge` in `pnpm-workspace.yaml`. Dependabot PRs get no Actions
secrets, so the preview deploy skips them.

Merge policy ([dependency updates](../standards/dependency-updates.md) 4.0.0): a
patch-only PR (`blast-radius:low`: every update a patch, nothing under
`.github/`) merges on green CI without a changelog review. Every other Dependabot
PR, a dev dependency's minor update included (`blast-radius:med`), merges by hand
after CI passes and the changelog is reviewed. Foundry has no auto-merge.
