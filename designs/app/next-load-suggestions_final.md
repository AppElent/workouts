# Next-load suggestions: data model, approved (APP-1223)

Status: **Data model (approved)** by Eric on 8 Dec 2026. The build follows this
document; implementation pending.

There is no screen design for this issue (Eric: "Design issue: no"). The
suggestion reuses the existing plan line, set row and Now card. The one open
decision is the schema change for "suggestions off per routine".

## Change

One new optional field on the existing `routines` table:

| Field | Type | Notes |
| --- | --- | --- |
| `loadSuggestions` | `v.optional(v.boolean())` | Absent means **on**. Only `false` is stored; switching it back on removes the field. |

No new table, no index, no relation. The suggestions themselves are not stored:
`packages/core` computes them from the previous session's sets each time.
Accepting one writes the Planned Set through the existing set mutations
(ADR 0012), so `workoutSessions` does not change.

## Reading the switch

- A session started from a routine (`workoutSessions.routineId`) reads that
  routine's `loadSuggestions` when the session plan is seeded.
- Train now (no `routineId`) always suggests.
- A session whose routine was deleted suggests, as Train now does.
- No snapshot on the session: switching it off during a session takes effect the
  next time the plan is seeded.

## Writing the switch

- `routines.create` and `routines.update` get an optional `loadSuggestions` arg.
  An absent arg leaves the stored value as it is, so the web editor, MCP
  `create_routine` and older installed apps, which never send it, cannot reset it.
- Only the mobile routine editor shows the switch (one row, "Gewichtsvoorstellen",
  existing switch row component). Web and the watch do not show suggestions
  (out of scope), so they get no switch.

## Existing data and other clients

- Existing routines: unchanged, no migration. Absent = on, so every routine
  suggests after release, as the issue asks.
- `routines.list` spreads the document, so web, MCP `list_routines` and the
  watch's `/watch/v1/routines` pass the field along or ignore it. Older installed
  apps ignore it.
- Account export: carried automatically (`convex/lib/personalData.ts` exports
  whole `routines` documents). Account deletion and Clear test data delete the
  rows as today.
- APP-1224 (rotation) stores its state in a separate per-user row, not on
  `routines`, so the two schema changes do not overlap.

## Rollback

Removing the feature leaves an unused optional field; Convex accepts it as long
as the validator stays optional. No data to restore.
