---
type: contract
description: Read when changing Run or Ride logging, Activity history, or endurance progress.
version: 1.1.0
status: current
---

# Endurance

Manual logging on iOS and Android uses the shared Convex backend. Runs and rides
are completed Activities. Strength Sessions retain their storage and are adapted
into shared history.
## Behavior

| Screen | Immediate job and primary action | Navigation and native pattern |
| --- | --- | --- |
| Log run / Log ride | Record date/time, distance and exercise duration; Save activity | Home, activity picker or filtered history opens a native stack screen using the shared form seam. Optional details are progressively disclosed. Save replaces creation with details; edit returns to details. Back asks before discarding changed input. |
| Activity detail | Review a saved activity; Edit | History or Save opens a stack screen. Grouped metrics and optional details use opaque surfaces. Delete uses the shared confirmation with a sport-specific label and returns to history. |
| Activity history | Find completed activities; Log run/ride for the selected sport | Home See all or Train opens a stack screen. Native segmented/menu selection filters All, Strength, Running, Cycling. Rows open sport-specific details; Load more retrieves older records. |
| Progress, Running/Cycling | Review weekly distance, duration and average pace/speed; choose week | Existing Progress tab retains Exercises and Body. Running/Cycling show the current week and eleven preceding weeks using native chart adapters. Week navigation uses local Monday boundaries. The current week shows the sport's Weekly Goal, a 4-week rolling pace or speed line and the Best Efforts follow the charts. |
| Weekly Goal | Set, change or remove the sport's goal; Save | Progress opens a form sheet. Whole kilometres 1–1000; decimals are rounded down on entry; Save is disabled outside the range and offline. |
| Home | Review this week and continue/log training | Existing native tab retains active strength resume. Recent completed activities lead to details; See all opens history. The illustrative run recommendation is replaced by working logging actions. |

## States

New views distinguish loading skeletons, an empty history or empty week, and
query errors with retry. Mutation errors preserve the form and surface a toast;
pending buttons prevent repeated submission. Shared form scrolling and native
headers handle keyboard/safe areas; text wraps at large type sizes. Labels and
new content are available in English and Dutch. Long titles and notes remain
readable in details rather than being silently truncated.

## Data

- New Activity envelopes link one-to-one to endurance details. Distances are
  metres, duration is seconds excluding breaks, timestamps are epoch milliseconds.
- Manual creation uses a stable client identifier to deduplicate retries. Optional
  fields may be cleared by editing. Server functions enforce user ownership.
- Mixed history uses bounded indexed pages; date-range totals drain all pages.
  Counts never depend on the recent-list limit. Pace and speed derive from total
  distance and duration, rather than averaging individual activities' rates.
- Nutrition receives only a completed-activity boolean for a local calendar day.
  Nutrition goals, calories and expenditure remain independent.

- Runs and Rides can be imported from Apple Health on iPhone
  ([ADR 0019](../adr/0019-opt-in-apple-health-imports.md)). An imported Activity
  carries `source: "appleHealth"` and may carry a read-only maximum heart rate;
  history and details show the source on every platform. It edits like any
  other Activity, and a later import never overwrites it. Its delete
  confirmation adds that it will not return with a later import.

## Progress (APP-1816)

- **Weekly Goal:** `enduranceGoals` holds at most one goal per sport,
  `weeklyDistanceMeters` in whole kilometres from 1 to 1000, enforced by the
  server. It shows on the current week only: progress, "km to go" or "Goal
  reached". Without a goal, the week's total and "Set a weekly goal". Older
  weeks show no goal. Exported; removed with the account and by a test-data reset.
- **Rolling line:** each shown week's point is total duration over total
  distance for that week and the three before it, so the query reads 21 extra
  days. An empty window is a gap. Fewer than two weeks with activities draws no
  line and explains why. Runs plot pace with higher as faster; rides plot km/h.
- **Best Efforts** ([ADR 0019](../adr/0019-opt-in-apple-health-imports.md)):
  the best average pace among whole runs of at least 5 km and at least 10 km,
  and the longest ride. `enduranceActivities.bestEfforts` computes them on
  every read, never stores them, so an edit or delete corrects them at once.
  It reads the few best rows from the ranking each Activity's details carry
  (APP-1860), so it covers the whole history; while any of the user's rows
  predates the `backfillBestEffortRank` migration it falls back to the most
  recent 4000 Activities. A kind needs at least two qualifying
  Activities; a tie goes to the earliest. The badge shows on that Activity in
  history and details.

## Out of scope

GPS, imports other than reviewed Apple Health runs and rides, plans, offline synchronization, imperial units, best efforts from
partial splits (APP-1817), goal history.

## Acceptance

Automated coverage includes parsing, calculation, duplicate-save protection,
discard confirmation, clearing optional values, ownership, cursor isolation,
pagination, complete weekly totals, exports, and the nutrition day marker.
Evidence: [endurance verification](../records/2026-09-25-endurance.md).
