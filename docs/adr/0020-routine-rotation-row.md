---
type: decision
description: Read before changing the routine rotation, the trainingRotations table, Next up, or what finishing a Strength Session advances.
version: 1.0.0
status: accepted
date: 2026-12-25
---

# One rotation row per account, advanced by the server's finish

People who train a split (Push, Pull, Legs) had to remember which routine came
next. APP-1224 adds a rotation and a Next up card on Home and Train
([companion](../../designs/app/rotation_final.md)). The owner settled the
design and data model under the factory runbook: no choice was both good and
hard to reverse.

## Decision

- **Storage.** A new `trainingRotations` table holds at most one row per account
  (`by_user`): `routineIds`, 1 to 20 routine ids in order with repeats allowed,
  and `nextIndex`, the position of the next routine. No row means no rotation.
  Foundry has no profile table, and putting a position on each routine would
  not allow repeats and would need an order kept across rows.
- **Advance in the shared finish.** `finishSession` in
  `convex/lib/strengthSession.ts` moves `nextIndex` one on, wrapping, when the
  finished session's `routineId` is the routine at `nextIndex`. The phone, the
  web, the watch and MCP all finish through it, so every client advances. A
  session that was already completed returns early and never advances twice.
  Cancelling, another routine, or no routine leaves the rotation alone.
- **Skip by position.** `rotation.skip` takes the index the client showed and
  the routine it showed there, and does nothing when the rotation has moved on
  or another routine now sits at that index (one deleted elsewhere), so a
  double tap or a stale screen skips once and never the wrong routine. The
  routine is optional for builds that send only the index (APP-2212).
- **Deleting a routine prunes.** `routines.remove` removes every occurrence and
  keeps `nextIndex` on the same next routine, or on the one after a removed
  next routine, wrapping. An emptied rotation's row is deleted.
- **Whole-list saves.** `rotation.save` replaces the list and the index, checks
  that every routine belongs to the account, and deletes the row for an empty
  list. It carries `base`, the rotation the editor started from, and refuses
  the write (`operationConflict`, or `recordDeleted` once cleared) when that no
  longer matches, so a stale editor never undoes a finish or recreates a
  cleared rotation.
- **Personal data.** The table is registered in `convex/lib/personalData.ts`:
  exported, removed with the account, and cleared with test data.
- **Phone only.** The editor and Next up are on the phone ([ADR 0017](0017-mobile-leads-web-shares.md)).
  The web, the watch and MCP do not show the rotation yet.

## Consequences

- Widening schema change: a new table and no migration. Rollback removes the UI
  and functions; the table can stay empty or be dropped after its rows go.
- `rotation.get` computes the suggested top set from the first exercise of the
  next routine with the same next-load suggestion a session would offer.
