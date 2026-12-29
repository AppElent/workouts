---
type: contract
description: Read when changing the Nutrition Diary, weekly review, Nutrition Goals, Capture Drafts, or diary corrections.
version: 1.2.0
status: current
---

# Nutrition Diary

A person sees what they ate per day and Meal Slot against their Nutrition Goals,
and resolves notes about intake later. Mobile only; the web app has no diary.
The one exception is the Weekly Check-in, which the web dashboard also shows
([ADR 0022](../adr/0022-weekly-check-in-on-the-web.md)).
Studies: [diary](../../designs/nutrition/diary_final.html),
[check-in](../../designs/nutrition/check-in_final.md),
[weekly overview](../../designs/nutrition/week_final.html),
[goals](../../designs/nutrition/goals_final.html).

## Behavior

### Day screen

- **Header.** Native large title collapsing to inline (`headerLargeTitleEnabled`,
  `headerTransparent` on iOS). Top-right holds at most one direct action (calendar)
  plus a ⋯ menu that keeps every existing screen action. The calendar shows
  logged-day indicators.
- **Week strip.** Each day's fixed-height marker row shows, in order, a logged
  dot, a bolt when a completed Activity falls on that local day (decorative; never
  affects goals or totals), and a note icon for open Capture Drafts. No legend
  and no separate "trained" line, so days never shift vertically. Selected:
  [round 4](../../designs/nutrition/diary_round4.html), option A.
- **Rows.** Tap opens the entry editor; other actions follow the shared
  actionable-list contract.
- **Section menus.** A Meal Slot with actions makes its title the trigger
  (`Lunch ⌄`); no ⋯ beside its add button; empty sections have no menu.
- **Selection.** The bulk route. Long press → Select enters it with that row
  selected; the large title shows the count, each section has "All", a bottom
  toolbar replaces the tab bar, and Done exits. Batch actions apply to Diary
  Entries only.
- **Copy and move.** One sheet: the verb (segmented) sets the title, then nearby
  days as tiles plus a calendar tile, then the target Meal Slot, then an impact
  preview.
- **Summary.** A compact card in the [macro layout](../../designs/app/cards-charts_final.md)
  (APP-1219): the kcal ring with eaten / goal and what is left (over the goal:
  `warn`, ▲ and words), the macros as value / target on one line with a bar, a
  macro without a target as its value alone without a bar, and one "All goals"
  row carrying the worst status as a badge. Without a calorie goal the ring is
  dashed and says so, with "Set a goal ›" to Goals; the card keeps its shape. In the full view a figure lists its
  sources ranked by contribution and split per Meal Slot; a source opens its
  editor. Incomplete totals (`≥`) list items without a value first, each with a
  fill-in action; approximate totals (`~`) say so. Ranking is a pure function in
  `@foundry/core`.

### Corrections

"Aanvullen" updates the source Food and only the tapped Diary Entry, applying only
the explicitly changed nutrients scaled to its logged quantity. Other entries,
including the same Food on the same day, are unchanged. Shipped Foods follow the
Fork behavior. Without a source Food, only the entry changes, the scope is
explained, and no Personal Food is created. See
[ADR 0011](../adr/0011-explicit-nutrient-correction-from-diary.md).

### Capture Drafts

- A draft renders inline under its date and Meal Slot, visually distinct from
  Diary Entries, and never counts toward totals or goals.
- **Create.** The food browser offers "Save as note" whenever the search has text
  and in the no-results state. It saves the text for the current date and Meal
  Slot online, then returns to the diary; the appearing note is the confirmation.
  Typing causes no remote writes.
- **Resolve.** Tap opens the food browser for the draft's date and Meal Slot with
  the note as the query. Leaving after logging at least one entry there removes
  the draft; logging nothing keeps it.
- **Row actions.** Edit text, Change meal, Delete.
- **Other days.** When drafts exist on other dates, one banner line ("N unresolved
  notes on earlier days") opens the oldest.

### Weekly review

- **Period header.** Large title named for the period ("Deze week", "Week 38")
  with its range below. A period strip mirrors the day strip: recent periods as
  chips with logged-day dots, swipe for older; the calendar selects a whole period.
  No prev/next buttons.
- **Period summary.** One card: the leading nutrient per day as SVG bars with the
  goal band; other goals as status squares per day (fill, outline, dash, never
  colour alone); "Alle doelen" with the worst miss. Figures show the average plus
  "x of y days" within goal. A bar opens that day's sources; a source on several
  days asks which day first.
- **Goals over time.** Each day compares with the goal effective then. A goal
  change steps the band and adds one line naming it. Days before the first goal
  are neutral and excluded from "x of y days".
- **Day rows.** Tap opens the day; long press offers open, that day's goals,
  and "Don't count in expenditure" / "Count in expenditure" on a logged past
  day. No swipe or selection mode. Each day shows its draft count, and
  "not counted" when the person unmarked it (Complete Days, ADR 0021).
- **Weekly Check-in.** The current week shows the check-in card above the
  period summary in every state: the expenditure estimate, the weight trend,
  low days with "Don't count them", the Goal Rate, the proposed calorie goal and
  "Apply from <next Monday>"; with too little data, how many complete days and
  weigh-ins are missing and the weigh-in field; with a weight trend over
  1.5 kg a week or an expenditure over 6000 kcal, no proposal and a prompt to check
  recent weights and days. Home shows the same card only when a proposal is
  ready and that Monday's check-in is not yet applied; applied stays applied
  when later logging moves the estimate. Goals change only on Apply, from next
  Monday, and Apply refuses a card whose day is no longer today. A second
  Apply for the same Monday, from another device or a card that did not
  refresh yet, writes nothing and returns the saved goal. Around midnight a
  device in a later time zone may apply next Monday first; a device still on
  the earlier date then shows that later week, applied, and never writes its own. Once the calorie
  goal of an applied week is removed, the check-in is offered again. Study: [check-in](../../designs/nutrition/check-in_final.md).
- **Web check-in.** The web dashboard shows the same check-in from the same
  query in every state: the estimate, what is missing with the weigh-in field,
  low days with "Don't count them", the Goal Rate, the proposal and Apply. A
  decision on either surface shows on the other at once. Counting a day again
  stays in the app's day rows.
- **Week rollover.** The current week, on the weekly review and the web
  dashboard, follows the local clock: at Sunday-to-Monday midnight, and on
  returning from the background, it shows the new week; a time zone change
  moves the next midnight with it. An older week the person chose stays.
- **First Run.** The first-run sheet offers the Goal Rate as an optional step.
  It shows the account's saved Goal Rate (Maintain when there is none). A
  choice saves at once and carries into the first check-in; a failed save
  shows the saved one again; untouched, nothing is saved.
- **Weigh-in.** One number field and Save, in kg, labelled above the field
  ("Weight today"), never by a placeholder that a narrow phone cuts short: on Home's "This week" card
  (or its own card for an account without Activities) while today's weigh-in
  is missing, and in the check-in while weigh-ins are
  missing. It saves a Body entry.

### Goals editor

- A `formSheet` draft editor with ✕/✓ that locks while saving; failures use the
  retry toast.
- Values are inline fields in their rows with the shared
  [replace-on-focus](../standards/number-fields.md) behavior; on
  iOS an input accessory offers ‹ › and "Klaar". A deep link focuses its field.
- A value's kind (minimum, maximum, range) is a row menu under its name, also
  holding remove; long press opens it; swipe reveals only remove.
- Presets and "remove all" apply directly with undo, since nothing saves until ✓.
  A preset is one row with its source and the number of values changed since.
- Unset items stay listed in their own section with +; adding fills the default
  and focuses it.

## States

Header and period strip stay in every state so other periods remain reachable.
Pending sync is one line above the summary. An empty period is not a dead end
(APP-1284): it shows the period before it (logged days and averages per logged
day) and one action: "Log today" for the current period, which opens food
logging for today, else opening its first day.

## Invariants

- Diary Entries are snapshots; editing a source Food does not change history.
- Missing nutrient values are not zero.
- A Logged Combo and its Diary Entries are never counted twice.
- Activities never feed the expenditure estimate or a Nutrition Goal
  ([ADR 0021](../adr/0021-energy-balance-from-intake-and-weight.md)).
- Capture Drafts are not intake. Saved drafts are account-owned
  ([ADR 0014](../adr/0014-online-first-account-data.md)).

## Out of scope

AI parsing of a note into entries; blocking Complete Day on drafts.

## Acceptance

iOS first in English/Dutch, light/dark, and larger text; Android keeps working
through adapters. Evidence: [diary redesign](../records/2026-10-06-nutrition-diary/README.md),
[nutrition prototype](../records/2026-09-20-nutrition-prototype/README.md).
