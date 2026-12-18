---
type: decision
description: Read before changing the Apple Health import, the healthImports ledger, record sources, the manual-over-Health weight rule, or best efforts.
version: 1.0.0
status: accepted
date: 2026-12-18
---

# Opt-in imports from Apple Health, and whole-activity best efforts

Foundry logged runs, rides and weight only by hand. Many people already record
them in Apple Health, through an Apple Watch, another app or a smart scale.
Eric approved the design and data model on 18 Dec 2026
([companion](../../designs/app/apple-health_final.md), APP-1220; build APP-1812).

## Decision

- **Opt in, reviewed, read only.** On iPhone, Profile › Preferences › Apple
  Health explains the import, asks for read access to workouts, heart rate and
  body mass, and shows the last 90 local days for review. Nothing is saved until
  the user confirms; closing the review saves nothing and leaves the import off.
  Foundry never writes to Health and uses no background delivery.
- **After the first review** the app imports new items when it opens, querying
  from the last check minus 7 days. A likely duplicate is never imported
  automatically; "Check now" reads 90 days and shows a review.
- **What is imported.** Running and cycling workouts with a distance, except the
  ones Foundry's own Watch app wrote (source bundle id starting with
  `com.appelent.foundry`), and the earliest body-mass sample of each local day.
  A likely duplicate (overlap with an Activity of the same sport, or with another
  Health workout of the same sport) starts unchecked with its reason.
- **Ledger.** `healthImports` holds one row per item the account has seen:
  imported, or left unchecked. The key is `workout:<HealthKit UUID>` or
  `weight:<YYYY-MM-DD>` (the sample's own time zone when Health stores one,
  otherwise the phone's). The server writes the record and its ledger row in one
  transaction and skips known keys, so a retry, a second phone or a later check
  never duplicates, and a deleted item never comes back. Deleting a record leaves
  its row. The ledger is bookkeeping: `export: false`, removed with the account
  and by a test-data reset.
- **Sources.** `activities.source` and `bodyMetrics.source` are
  `"appleHealth"` for imported records and absent for hand-logged ones. Only the
  import sets them; they are shown in history, details, delete confirmations,
  Body and connected apps. An imported record is a normal record: it can be
  edited, and a later import never overwrites it. `enduranceActivityDetails.maxHeartRate`
  is read-only and set only by the import.
- **Manual over Health.** Both weights stay. On a local day with a hand-logged
  weight, a Health weight does not count: one rule in `packages/core`
  (`markUncountedWeights`) runs in `bodyMetrics.list` and `latest`, so Body, the
  trend, the latest weight for bodyweight exercises and connected apps agree. A
  manual row with only body fat or measurements does not hide it. Callers pass
  `utcOffsetMinutes`; without it the server compares UTC days.
- **Best efforts (phase 2, APP-1816).** Fastest runs and the longest ride are
  computed from whole activities when read, never stored, so an edit or delete
  corrects them. Splits per kilometre are a separate decision (APP-1817).
  Amended 18 Dec 2026 (APP-1860, approved by Eric): each Activity's details
  also hold its ranking (`sport`, `occurredAt`, a run's pace band and seconds
  per km, from `bestEffortRank` in `packages/core`), written in the same
  mutation as the Activity. The query reads the few best rows from two indexes
  instead of the latest 4,000 Activities, so there is no cap. No per-user
  summary is stored, so an edit or delete still corrects the result at once.

## Consequences

- The app needs the HealthKit entitlement on the phone's App ID, a new build,
  and updated privacy answers. The watch target's own entitlement is APP-1184.
- Changes and deletes in Health are not followed. A deleted item can only come
  back by removing the account's ledger (account deletion or a test-data reset).
- Two phones in different time zones can file a weight near midnight under two
  days: at most one extra weigh-in, which can be deleted.

## Considered

`externalId` on each record plus a tombstone table: two new indexes, a third
table and changed delete mutations, for the same guarantees.
