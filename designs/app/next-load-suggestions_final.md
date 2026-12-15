# Next-load suggestions: data model, approved (APP-1223)

Status: **Data model (approved)** by Eric on 8 Dec 2026, extended with two more
optional fields on 11 Dec 2026 (APP-1497, "Beide velden goedkeuren en de PR
afmaken"). Implemented in workouts#432.

There is no screen design for this issue (Eric: "Design issue: no"). The
suggestion reuses the existing plan line, set row and Now card. The one open
decision was the schema change for "suggestions off per routine"; the build
showed two more fields were needed (see "Added on 11 Dec 2026").

## Change

One new optional field on the existing `routines` table:

| Field | Type | Notes |
| --- | --- | --- |
| `loadSuggestions` | `v.optional(v.boolean())` | Absent means **on**. Only `false` is stored; switching it back on removes the field. |

No new table, no index, no relation. The suggestions themselves are not stored:
`packages/core` computes them from the previous session's sets each time.
Accepting one writes the Planned Set through the existing set mutations
(ADR 0012), so `workoutSessions` does not change.

## Added on 11 Dec 2026

Two more optional fields, approved by Eric on 11 Dec 2026 (APP-1497). Neither
needs a migration; older apps never send them.

| Field | Type | Notes |
| --- | --- | --- |
| `sets.plannedReps` | `v.optional(v.number())` | The reps a set was planned at. The app sends it for every set logged from a plan, so the next suggestion judges the set against its own target, also when a drop or failure set took a planned slot. Absent: no plan, or logged before APP-1223; in a session where no set stored it, the Planned Set at the same position among non-warm-up sets is used. |
| `workoutSessions.exercises[].plannedSets[].percentOfOneRepMax` | `v.optional(v.union(v.number(), v.null()))` | A number: planned as that share of the 1RM, so a suggestion leaves it alone (also when planned through MCP). Null: planned as a load. Absent: a plan from before APP-1223, which gets no suggestion. APP-1348 asks for the same field. |

With these, after a hit or a miss the suggestion keeps the planned reps; without
a plan a hit repeats the reps reached. Only working sets are judged.

## Reading the switch

- During an active session, the phone subscribes to `sets.suggestionHistory`
  for each exercise. The query reads `loadSuggestions` from the Routine
  referenced by `workoutSessions.routineId`. The session stores no snapshot
  of the switch.
- When another device turns suggestions off, the query returns
  `{ enabled: false, sessions: [] }`. The phone hides outstanding offers
  on receipt without reseeding the plan. Accepted targets stay in place
  ([Training contract](../../docs/contracts/training.md#strength-session)).
- Train now (no `routineId`) always suggests.
- A session whose routine was deleted suggests, as Train now does.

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
