---
type: decision
description: Read before changing the weekly check-in, the expenditure estimate, complete days, the goal rate, or anything that would feed Activities into Nutrition Goals.
version: 1.0.1
status: accepted
date: 2026-12-25
---

# Energy balance from intake and body weight, never from Activities

Nutrition Goals never changed on their own, and the Goals screen said it used
no Activity or body data. The weekly check-in (APP-1221,
[companion](../../designs/nutrition/check-in_final.md)) estimates expenditure
and proposes a calorie goal.

## Decision

- **Inputs.** Energy balance is worked out from logged intake and body weight
  only. Activities, calories burned and Apple Health energy never feed the
  estimate or a goal. A training day's higher intake shows up in the average
  like any other day.
- **Complete days.** A logged past day (at least one Diary Entry) counts as
  complete unless the person unmarks it. Today never counts, nor does a day
  whose energy total is incomplete (an entry without an energy value).
  `nutritionDayExclusions` stores one row per unmarked day (`userId`, `date`);
  no row means complete, so existing accounts need no backfill. The row is
  personal data: exported and deleted with the account, cleared by a test-data
  reset.
- **Estimate.** A pure function in `packages/core`
  (`estimateEnergyBalance`) reads the 21 days before today. It needs 10
  complete days and 4 weigh-in days; otherwise it returns what is missing.
  One weight per local day (a hand-logged weight beats an Apple Health one, as
  in ADR 0019), a least-squares line through them; expenditure = average intake
  on complete days − slope × 7,700 kcal/kg. Weights in pounds are converted.
- **Goal rate.** `nutritionGoalPreferences.goalRate`: −0.5, −0.25, 0 or
  +0.25 kg a week; absent is 0. A goal rate saved before any reordering
  creates the preferences row with an empty `displayOrder`, which means the
  default order. The proposal is expenditure + rate × 7,700 / 7, rounded
  to 10 kcal and never below 1,200 kcal.
- **Accept only.** Goals change only through `energyBalance.accept`, which
  recomputes the estimate on the server, refuses a proposal that no longer
  matches (`operationConflict`), and writes a goal version from next Monday
  with the calorie maximum replaced and every other goal kept (a calorie
  minimum stays only if it is not above the new goal). This week's goals never
  change.

## Consequences

- The estimate trusts logging: low days are flagged (under half the average)
  so the person can unmark them; nothing is excluded silently.
- One UTC offset (the phone's current one) maps weigh-ins to days for the
  window, so a weigh-in near midnight across a DST change may land on the
  neighbouring day. The effect on a 21-day line is negligible.
- The web app has no Nutrition Diary, so the check-in is mobile only
  (ADR 0017). Superseded for the check-in itself by
  [ADR 0022](0022-weekly-check-in-on-the-web.md).

## Way back

Revert the app and function code, but keep the schema additions (the
`nutritionDayExclusions` table and the optional `goalRate` and
`checkInAppliedFrom` fields on `nutritionGoalPreferences`) and the table's
entry in `convex/lib/personalData.ts`, which every table needs and which keeps
export and deletion covering it. Rows written while
the check-in was live carry them, so the previous schema would refuse to
deploy. Older code ignores them. To remove them too, first clear the two
fields and empty the table with a migration, then deploy the old schema.
Accepted goal versions are ordinary versions and stay editable in Goals.
