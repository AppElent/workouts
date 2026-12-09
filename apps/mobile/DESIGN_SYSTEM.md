# Foundry mobile design system

## Identity

Foundry is an iOS-first fitness utility: energetic for progress, calm for data
entry, and compact for daily use. The lime accent identifies actions, the
selected state, progress, and highlighted data (see the accent rule). Opaque neutral surfaces carry content; native chrome
owns system materials. `src/theme/tokens.ts` owns the system type ramp, 4-point
spacing scale, semantic colors, and corners.

Pills identify principal actions and compact chips. Cards represent objects or
summaries; grouped fields use rows and separators. The approved Profile study
permits iOS settings icon tiles in the system tints (`tile*` tokens, per scheme),
an exception to the single lime accent. Android shows the plain icon instead.

## Accent rule

Approved in the [cards and charts study](../../designs/app/cards-charts_final.md) (APP-1219).
Titles, large titles and navigation bar titles use `text`. Lime (`accentFill`
as a fill, `accent`/`accentInk` as ink) marks only:

- **Actions**: the primary pill, text actions such as "Doel instellen ›", the + on a meal.
- **The selected state**: the selected day, segment or tab.
- **Progress toward a goal**: a macro bar, the kcal ring, the session's progress strip.
- **Highlighted data**: at most one value per card that the screen is about
  right now: a record, the current period in a chart.

Plain data values (tiles, totals, list metrics) use `text`, their labels
`textMuted`. A delta is neutral: an arrow and words, never colour alone, and
always the absolute change with its unit, never a percentage. Sport tints
(`sportMeta`) name an activity type and are not the accent. Warn (`warn`) is
for over a limit, never for a normal drop.

Do: "Doel instellen ›" in lime, the selected day in lime, a record badge.
Don't: "Samenvatting" or "Voortgang" in lime, the volume in the summary in
lime, a lime title above a list.

Summary cards, stat tiles, empty states, charts, deltas, highlights, activity
rows and the macro layout follow the study's component table.

## Adopted patterns

| Task | Shared contract | Foundry binding |
| --- | --- | --- |
| Numeric input | [Number fields](../../docs/standards/number-fields.md) | InlineNumberFieldRow for rows; Diary Entry quantity composition for amount tasks. Goals study selects replace-on-focus; the existing component has no such prop yet. |
| Editing | [Editor presentations](../../docs/standards/editors.md) | Native Stack screens/formSheet; serving creation uses the Diary Entry keyboard overlay. |
| Row actions | [Actionable lists](../../docs/standards/lists.md) | InsetList/InsetRow on iOS; SwipeableRow on Android and text-input rows. Product contracts select the tap action. |

`src/ui/form.tsx` is the design-system seam for data entry and grouped content:

| Interface | Use |
| --- | --- |
| `FormScreen` | Keyboard-aware scrolling plus one safe-area primary action |
| `FormSection` | Related rows with a heading, separators, and optional help |
| `GroupedSurface` | A composed summary that must remain one visual object |
| `FormTextField` | Labeled text entry with semantic error placement |
| `InlineNumberFieldRow` | Compact numerical entry with unit and accessory |
| `DisclosureRow` | Progressive disclosure or navigation to more detail |
| `AddRow` | Add an item inside the section it affects |
| `StepperField` | Small bounded numeric adjustment with a 44-point hit area |
| `TextAction` | Cancel, neutral, or destructive secondary action |

Primary actions use `PrimaryButton`. `GhostButton` remains a compatibility
primitive for unmigrated screens, not the default for disclosures, additions,
cancellation, deletion, or navigation.

On iOS 26+, dirty Save uses the native prominent toolbar item with `accentFill`;
clean Save is plain and disabled. Native chrome owns its shape/material. The
[Diary Entry screen](src/features/nutrition/diary-entry/diary-entry-editor-screen.tsx)
is the current binding; preserve platform fallbacks.

## Product flows

Read the affected contract:

- [Nutrition Diary](../../docs/contracts/nutrition-diary.md): diary, weekly review, goals, Capture Drafts.
- [Nutrition logging](../../docs/contracts/nutrition-logging.md): food search, amount editor, Servings, one-off logging.
- [Nutrition foods](../../docs/contracts/nutrition-foods.md): library, food editor, Combos, measures.
- [Training](../../docs/contracts/training.md): routines, start activity, Strength Sessions.
- [Profile](../../docs/contracts/profile.md): account, settings, and summaries.
- [First Run](../../docs/contracts/first-run.md): the new-account start towards goals and a first log.

## Diary Entry exception

The [Round 5 study](../../designs/entry-editor/round5.html) selects the quantity
capsule, serving/menu pills, combined product/nutrient card, and keyboard accessory.
Its 72pt circular step controls with 40pt fine steps between them, `type.quantityCompact` (44pt), and `type.table`
(14pt) are scoped to this editor; other screens retain the shared form composition.
`GlassSurface` owns material, `SelectionMenu` platform selection, and the feature
owns quantity interaction and serving creation.

The installed runtime crashes when SwiftUI hosts enter `InputAccessoryView`'s
keyboard window. Keep those hosts in the keyboard-avoiding overlay inside the
sheet, with the keyboard observer mounted before focus. This is a runtime-specific
workaround, not a general popup restriction. See the [observed evidence](../../docs/records/2026-10-04-diary-entry-editor/README.md).

## Strength session exception

The [session redesign](../../designs/app/session_redesign_final.md) scopes these to
the [session](src/features/strength-session/strength-session-screen.tsx) and
[set editor](src/features/strength-session/set-editor-screen.tsx), and the
[exercise overview](src/features/training/exercises/exercise-detail-screen.tsx):

- `type.value*` numerals (hero to compact) and `type.overline` labels, the
  `surface3` control fill and the `dock` card fill, all from the round-2 canvas.
  Big numerals with stepper pairs are read and tapped mid-set.
- `TrendLine` ([src/ui/trend-line.tsx](src/ui/trend-line.tsx)) for a frameless
  trend scaled to its own range; `BackLink` ([src/ui/back-link.tsx](src/ui/back-link.tsx))
  where a back control must name its destination ("‹ Sessie", "Terug naar sessie").
- The editor's Log is a bottom pill, not a toolbar item, to
  stay in one-handed reach.
- At `fontScale` 1.35 and up, rows go to two lines without column heads, the session
  title moves into the body, the progress line stacks the set count over the volume,
  percent chips go to two columns, and dock pills become rounded cards. Sheet titles
  cap their scale at 1.3, and the recap title and the session dock (`TextScaleCap`)
  at 1.5, so the dock never covers the set list. The Nutrition day strip, the
  weekly review strip and the month calendar's weekday and day grid
  ([src/ui/month-calendar.tsx](src/ui/month-calendar.tsx)) cap at 1.5 too, with
  each label and number on one line, so a seventh-width day never wraps per
  character.

Native chrome owns material. The study's CSS glass values (dark chrome
`rgba(40,44,38,.5)`, strong `rgba(48,52,45,.78)`, hairline .16, blur 22px saturate
190%; light chrome .62, strong .84) only approximate it in HTML and are not tokens.
