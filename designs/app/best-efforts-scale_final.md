# Best efforts above 4,000 activities: data model, approved (APP-1860)

Status: **Data model (approved)** by Eric on 18 Dec 2026 in Helm: option A of
[round 1](best-efforts-scale_round1.md), "index per activiteit". No screen
change.

## Change

Optional fields on `enduranceActivityDetails`, from `bestEffortRank` in
`packages/core`, written with the Activity by `enduranceActivities.create`,
`update`, the Apple Health import and Load test data:

| Field | Notes |
| --- | --- |
| `sport` | Copied from the Activity; it never changes after create. |
| `occurredAt` | Copied; `update` patches it with the Activity. |
| `paceBandMeters` | Runs only: 10000, 5000 or 0, the longest best-effort minimum reached. |
| `secondsPerKm` | Runs only, when distance and duration are above zero. |

Indexes `by_user_sport_band_pace` and `by_user_sport_distance`.
`enduranceActivities.bestEfforts` reads the first two rows of each pace band,
the two longest rides and the earliest tie of the longest, then lets
`bestEfforts` in core decide.

## Existing data

Schema step **widen + backfill**: the `backfillBestEffortRank` migration fills
existing rows; the deploy workflows run it on dev, staging and production.
While a user still has a row without `sport`, the query uses the old
4,000-Activity read. The narrow step (make `sport` and `occurredAt` required,
drop the fallback and the migration) followed in workouts#526 (APP-1869).

The production backfill runs from the deploy workflow, not by hand: Foundry's
Convex standard requires that, so no separate go is asked for the run itself;
merging this PR is the approval.
