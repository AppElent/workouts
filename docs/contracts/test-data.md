---
type: contract
description: Read when changing in-app Load or Clear test data.
version: 3.0.0
status: current
---

# Test data

Allowed accounts load or clear a synthetic dataset next to their real data, from inside the app.

## Behavior

- Show the **Test data** section in Settings, on web and mobile, only to an
  allowed account. The server gate `testDataAllowed(ctx)` in
  `convex/lib/auth.ts` matches the verified Clerk `email` claim against
  `TEST_DATA_EMAILS` (trimmed, case-insensitive) and requires
  `email_verified: true`. `testData.availability` answers the client;
  `testData.load` and `testData.clear` refuse any other caller with
  `unavailable`, even when called directly. Connected apps cannot call them.
- `TEST_DATA_EMAILS` lives only in the Convex functions environment
  (`testDataEmails` in `env.manifest.ts`). Production lists the owner;
  local, dev, and preview list the shared test account; staging lists no one.
  Set it to `,` to revoke everyone.
- Both Clerk instances use the native Convex integration: the session token
  (`aud: "convex"`) is what Convex reads, not the `convex` JWT template. Its
  claims (Dashboard › Sessions › Customize session token) must add
  `"email": "{{user.primary_email_address}}"` and
  `"email_verified": "{{user.email_verified}}"`; without them the gate stays
  off for everyone.
- Affect only the signed-in account, and only records marked as test data.
  Real data lives next to test data and survives both actions.
- **Load test data** clears the account's earlier test data, then writes the
  synthetic baseline, so repeating a load produces no duplicates.
- **Clear test data** removes only test data. Records the tester created by
  hand are real data and stay. Shipped Foods and Shipped Exercises remain.
- Neither action calls `deletePersonalData`, unmounts account providers, or
  clears device stores. The legacy `testData.reset` mutation always refuses,
  because old builds wiped the device after it succeeded.
- Use one combined training and nutrition dataset with a few weeks of history
  ending today: Routines, completed Strength Sessions, Runs, Rides, Body Metrics,
  Personal Foods, Combos, Nutrition Goals, and Diary Entries.
- Include data covering different testcases, not just ordinary populated screens.

## Dataset

Use one comprehensive dataset rather than separate selectable scenarios. Load
covers populated screens and compatible edge cases:

- Training history gaps, Personal Exercises, different Set types, and measured,
  estimated, and manual One-rep Maxes.
- Foods with different Servings, approximate or missing nutrition values,
  Forks, and Combos.
- Historical Diary Entries whose source Food changed or became unavailable;
  their snapshots retain their recorded values.
- Capture Drafts, effective-dated Nutrition Goal changes, and days with partial
  or no intake.

Loading failures and offline behavior require runtime testing; synthetic data
alone does not reproduce them.

## Marking

Each top-level record Load writes carries `isTestData: true`, indexed
`by_user_test_data` so Clear selects by caller and marker:

| Table | Marker | Clear |
| --- | --- | --- |
| `routines` | `isTestData` | Delete; prune the Rotation. |
| `exercises` | `isTestData` | Delete, unless a real Set uses the Personal Exercise; then keep it. |
| `workoutSessions` | `isTestData` | Delete with its `sets`. |
| `oneRepMaxes` | `isTestData` | Delete; rebuild references for touched exercises from the Sets that remain. |
| `activities` | `isTestData` | Delete with its `enduranceActivityDetails`. |
| `bodyMetrics` | `isTestData` | Delete with its `bodyWeights` and `bodyFatReadings` readings. |
| `nutritionLibraryRecords` | `isTestData` | Tombstone (`deleted`, next revision) so devices drop it; Load revives the tombstone. Editing a test food keeps the marker. |
| `nutritionDiaryEntries` | `isTestData` | Delete; bump the day's revision. |
| `nutritionGoalVersions` | `isTestData` | Delete. Load writes goals only into an account without goals. |
| `nutritionCaptureDrafts` | `isTestData` | Delete; adjust the day's draft count. |

Sets, endurance details, and body readings follow their parent. Draft counts,
day revisions, and strength references are recomputed, not marked.

On mobile, Load and Clear return the touched library ids; the phone re-reads
them so its personal food cache drops or gains them without a wipe.

## Limits

- Load and Clear do not block on a running Activity or Hosted Workouts: they
  never touch unmarked records. The baseline includes no Hosted Workouts,
  Apple Health imports, or Weekly Goals.
- Load refuses when an unmarked record already holds a baseline id.
- Each table is bounded; an account with more marked records than the limit
  gets `tooLarge`.
- One confirmation before each action says what it adds or removes.

## Acceptance

- The section shows for an allowed, verified account and hides for any other;
  direct calls from another account are refused.
- Loading twice leaves one baseline with the specified testcase coverage and
  recent dates, without duplicate records.
- Real training and nutrition records, goals, and drafts survive Load and
  Clear; Clear leaves no marked record and no orphaned child or derived row.
- Operations remain limited to the signed-in account.

Standard: [test data](../standards/test-data.md). Evidence:
[in-app test data](../records/2026-10-10-in-app-test-data.md) (the earlier
replace-all behavior).
