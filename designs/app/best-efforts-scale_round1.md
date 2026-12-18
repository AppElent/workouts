# Best efforts above 4,000 activities: data model, round 1 (APP-1860)

Status: **Decided** 18 Dec 2026: Eric chose **A** ([final](best-efforts-scale_final.md)). No screen change: the badge,
the Best Efforts card and their copy stay as approved in
[Apple Health import, best efforts and weekly goal](apple-health_final.md).

## Problem

`enduranceActivities.bestEfforts` reads two index ranges and joins them in
memory:

- the 4,000 most recent `activities` (newest first), and
- 4,000 `enduranceActivityDetails` rows (by `_creationTime`, **oldest** first).

Below 4,000 endurance activities this is exact. Above it, the two ranges no
longer cover the same activities: older activities drop out, and part of the
newest ones also lose their details in the join. A best effort then moves to a
worse activity, or disappears, without notice. The query also re-reads up to
8,000 documents on every change to either table.

Impact today: none (no account is near the cap). It matters for long-time heavy
users and large Apple Health imports.

## Options

### A. Rank in an index, per activity (recommended)

Add derived fields to each `enduranceActivityDetails` row, written in the same
mutation as the activity, so the database finds the best rows directly:

| Field | Type | Notes |
| --- | --- | --- |
| `sport` | `v.optional(enduranceSport)` | Copied from the activity; the sport never changes after create. |
| `occurredAt` | `v.optional(v.number())` | Copied; `update` already patches the detail row in the same mutation. |
| `paceBandMeters` | `v.optional(v.union(v.literal(0), v.literal(5000), v.literal(10000)))` | Runs only: the largest best-effort minimum the run reaches. |
| `secondsPerKm` | `v.optional(v.number())` | Runs only, when distance and duration are above zero. |

Two indexes:

- `by_user_sport_band_pace`: `userId, sport, paceBandMeters, secondsPerKm, occurredAt`
- `by_user_sport_distance`: `userId, sport, distanceMeters, occurredAt`

The query then reads about ten rows: the first two of the 10 km band, the first
two of the 5 km band, the two longest rides and any exact ties, plus the few
winning activities. `packages/core` `bestEfforts` still makes the final,
exact comparison and the "at least two qualifying" rule, so the rules keep one
source.

- **Correct at once:** create, update, delete and the Apple Health import write
  the fields in the same transaction as the activity. Nothing is summarised per
  user, so a deleted best needs no recompute: the next row in the index is the
  new best.
- **No cap:** exact for any number of activities, and cheaper than today.
- **Cost:** a schema change and a **one-time backfill** of existing rows. The
  query keeps the current scan as a fallback while any row of the user lacks
  the fields, so nothing breaks before or during the backfill. The backfill is
  an internal mutation that pages through `enduranceActivityDetails`; it runs
  on dev from the PR and on production once after merge (that run needs Eric's
  go as a production operation).
- **ADR:** amend ADR 0019: best efforts are still computed when read, from
  per-activity values that are written with the activity; no per-user summary
  is stored.

### B. Per-sport summary table

One row per user and kind, kept up to date by create, update and delete. Cheap
reads, but deleting or slowing down the current best needs a full recompute
over history (again capped, or a background job), and the summary can drift
from the activities. Breaks "never stored" more than A does.

### C. Page through history in a background job

A scheduled action pages through all activities and stores the result. No cap,
but the result is stale between runs and is again stored, so an edit or delete
does not correct it at once. More moving parts than A.

### D. Keep the cap, fix the join, park the rest

Read the details for exactly the 4,000 newest activities (so the join can no
longer mismatch), add the test at the cap, document the cap, and move the full
fix to milestone Future. No schema change, but above 4,000 activities older
bests still drop out silently.

## Recommendation

**A.** It removes the cap, makes the query cheaper and keeps "an edit or delete
corrects it at once". The only price is the schema change and one production
backfill run, which is additive and reversible (the fields are optional; the
fallback scan covers rows without them). If Eric prefers no schema change now,
**D** is the safe minimum.

## Tests either way

- A Convex test at the cap: 4,001+ activities where the best one is the oldest.
- Edit and delete of the current best moves the badge to the next best.
- For A: create, update, delete and the Apple Health import write the fields;
  the fallback scan runs while rows lack them; the backfill is idempotent.
