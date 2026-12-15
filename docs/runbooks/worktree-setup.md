---
type: runbook
description: Read when creating a worktree or its isolated Convex deployment.
version: 3.0.0
---

# Worktree setup

When T3 Code creates a worktree, it runs **Prepare worktree** synchronously
from the project's saved actions. [`t3.json`](../../t3.json) only supplies defaults
for **Import from t3.json**. For an existing project, set the saved command to

```sh
node scripts/workspace.mjs prepare --editor t3 --backend none --seed false || true
```

The thread still starts if preparation fails. Before starting a dev server,
using test login or pushing to Convex, check for both `.env.local` and
`apps/mobile/.env.local`. If either is missing, fix the setup error and run
`pnpm env:apply local --only file` from the worktree root to write both from
Infisical `dev`.

For manual setup or other editors, run the shared [workspace script](../standards/workspaces.md)
with `node scripts/workspace.mjs prepare --editor <host>` (for example, `codex`).
The [workspace policy](../../appelent.json) installs dependencies and writes the
same files. Worktrees share the dev deployment
`colorless-sturgeon-704`: runtime writes are visible to every worktree, so use
throwaway accounts for destructive checks.

## Isolated backends

Use your own Convex deployment for schema migrations, seeds, or destructive data work:

```sh
node scripts/workspace.mjs clean   # the hook already prepared this worktree in none mode
node scripts/workspace.mjs prepare --editor t3 --backend cloud --days 5
pnpm seed:reset <clerk-user-id>    # optional, only on the isolated deployment
```

Cloud mode needs `pnpm exec convex login`. It creates the deployment, applies its
Convex values, mints a deployment-scoped key into `.env.local`, pushes functions
once, and writes the client URLs. `--backend local` selects a local deployment on
this machine instead; keep `pnpm exec convex dev --env-file .env.local` running while
you use it. Restart Metro after the URL changes (`pnpm --dir apps/mobile start --clear`).

Preview without writing anything with `--dry-run`.

## Cleanup

```sh
node scripts/workspace.mjs clean        # before removing the checkout
node scripts/workspace.mjs gc --dry-run # outstanding resources across worktrees
```

Cleanup removes only what the workspace ledger owns: unchanged generated files,
scoped keys, and expired or deleted deployments. Modified files stay.
