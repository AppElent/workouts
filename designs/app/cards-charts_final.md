# Cards, charts and the accent rule: final design (APP-1219)

One shared style for Foundry's summary cards, stat tiles, empty states, charts,
deltas, highlights, activity rows and the macro layout, plus the accent rule.
The hillclimb issues build against it: APP-1228 PR 2 (delta rule, macro
layout), APP-1225 (Home, typed activity rows), APP-1226 (records and changes on
a past session) and APP-1222 (Progress overview).

- **Study:** [cards-charts_final.html](cards-charts_final.html) (visual
  reference: every component in dark and light, default and XXXL, NL and EN;
  before/after for Home, `/summary`, the nutrition day and Progress). Deciding
  round: [round 1](cards-charts_round1.html) ([screenshots](cards-charts_round1/)),
  also published as a Claude Artifact
  (https://claude.ai/artifact/BNxhTPCipGw4hJsm6WeRyb). Local HTML study, not a
  canvas.
- **Approved:** 8 December 2026, "Goedkeuren" with choices 1A–4A.
- **Look:** runtime tokens only (`apps/mobile/src/theme/palette.ts`,
  `tokens.ts`); sport tints from `sportMeta` / `lightSportMeta`. Example data:
  Friday 4 December 2026, week 49.
- **Data model:** none. No Convex change.

## Decisions

| # | Question | Chosen |
| --- | --- | --- |
| 1 | Deltas | **Always the absolute change** with unit and words ("▲ 320 kg meer dan vorige keer"). Never a percentage, so never "▲ 1279%". |
| 2 | Colour of a delta | **Neutral**: arrow and words in `text`. Lime only for a record (the record badge). |
| 3 | Kcal ring without a calorie goal | **Dashed empty ring** with the kcal eaten in the middle, "Geen calorie-doel" and the text action "Doel instellen ›" to Goals. The card keeps its shape with and without a goal. |
| 4 | Emphasis in a bar chart | **The current period in accent** with its value above and a bold axis label; the other bars neutral (`--bar`). |

## Accent rule

For `DESIGN_SYSTEM.md` and `apps/mobile/DESIGN_SYSTEM.md`, as written:

> **Accent rule.** Titles, large titles and navigation bar titles use `text`.
> Lime (`accentFill` as a fill, `accent`/`accentInk` as ink) marks only:
>
> - **Actions**: the primary pill, text actions such as "Doel instellen ›", the + on a meal.
> - **The selected state**: the selected day, segment or tab.
> - **Progress toward a goal**: a macro bar, the kcal ring, the session's progress strip.
> - **Highlighted data**: at most one value per card that the screen is about
>   right now: a record, the current period in a chart.
>
> Plain data values (tiles, totals, list metrics) use `text`, their labels
> `textMuted`. A delta is neutral: an arrow and words, never colour alone.
> Sport tints (`sportMeta`) name an activity type and are not the accent. Warn
> (`warn`) is for over a limit, never for a normal drop.

Do: "Doel instellen ›" in lime, the selected day in lime, a record badge.
Don't: "Samenvatting" or "Voortgang" in lime, the volume in the summary in
lime, a lime title above a list.

## Components

| Component | Spec | Binds to |
| --- | --- | --- |
| Summary card | Overline with the subject; the whole card taps through (chevron top right). Key values on one line in `text`, unit small and muted. Below: at most one chart or strip and one delta. Radius 18 (`cardLg`), `surface`. | New shared card in `src/ui/` |
| Stat tile | Value (`type.stat`, 21) in `text`, label as eyebrow. Optional delta below. Accent only when highlighted (a record, with the session's record badge). Missing value: "—" in faint plus the action. At XXXL tiles become rows in one list (label left, value right). | `/summary` tiles (`session-summary-screen.tsx`), Home tiles |
| What's missing (empty state) | Inside the card where the content would be: icon on `surface2`, what is missing (title), why or when it appears, and one action when one exists. No zero tiles ("0 activiteiten", "0:00"). | `src/ui/empty-state.ios.tsx` |
| Chart | Bare, scaled to its own range (bars from zero). One highlighted value in accent with its label above and a bold axis label; the rest `--bar`. Average as a dotted line with text. Every chart has a VoiceOver sentence (`accessibilityLabel`) with period, current value, delta, highest and average; nothing depends on colour. XXXL: taller chart, every other axis label. | `src/ui/chart.tsx`, `chart.ios.tsx`, `chart-frame.tsx`, `trend-line.tsx`, `week-bars.tsx` |
| Delta | ▲/▼ or =, the absolute change in bold with unit, and what it compares with ("meer dan vorige keer"). Neutral colour. A record gets the badge, not a colour on the number. | Shared formatter in `packages/core` or `src/ui/` |
| Highlights | *New record*: trophy tile on `accentDim`, overline in accent, the set, and the change from the previous best. *Since last time*: per exercise the top set then → now and the change; a record in accent with the word Record; a small base shows the absolute volume. Matches the session's record badge and Now card (`session_redesign_final.md`). | `/summary`, past session (APP-1226) |
| Activity row | 40 pt sport tile in the `sportMeta` tint with its icon, title, date · duration; on the right the key metric per type: strength volume + sets, run distance + pace, ride distance + speed, WOD time. At XXXL the metric moves under the title. | Home and Activity history (APP-1225), `sportMeta` |
| Macro layout | Ring with eaten / goal and "nog 840 kcal". Macros as *value / target g* on one line with a bar; without a target only the value, no bar. No calorie goal: dashed ring, "Geen calorie-doel", "Doel instellen ›" to Goals. Over the goal: `warn` with ▲ and words. Empty: ring without an arc and "Nog niets gelogd". At XXXL the ring sits above the macros. | Nutrition day hero in `src/features/nutrition/diary/` (APP-1228 PR 2) |

Titles in `src/ui/screen-header.tsx` and `coach-tab-stack.tsx` move to `text`
(APP-1228 PR 1 ships that token change first).

## Copy (NL / EN)

| Key | NL | EN |
| --- | --- | --- |
| Delta up / down / same | ▲ 320 kg meer dan vorige keer / ▼ … minder dan vorige keer / = gelijk aan vorige keer | ▲ 320 kg more than last time / ▼ … less than last time / = same as last time |
| Delta per week | meer dan vorige week / minder dan vorige week | more than last week / less than last week |
| Record badge | Record | Record |
| Record card | Nieuw record · Bankdrukken · 85 kg × 5 · 2,5 kg boven je vorige beste (82,5 kg × 5, 6 nov) | New record · Bench press · 85 kg × 5 · 2.5 kg above your previous best (82.5 kg × 5, 6 Nov) |
| Since last time | Sinds vorige keer · Push A · 24 november | Since last time · Push A · 24 November |
| Change words | kg zwaarder / rep meer / gelijk | kg heavier / more rep / same |
| Missing weight | Nog geen meting · Weeg je › | No weigh-in yet · Weigh in › |
| Empty week | Nog geen activiteiten deze week · Start een krachtsessie of leg een run of rit vast. · Activiteit starten | No activities this week yet · Start a strength session or log a run or ride. · Start activity |
| Empty volume | Nog geen volume om te tonen · Na je eerste krachtsessie zie je hier je volume per week. | No volume to show yet · After your first strength session you'll see your volume per week here. |
| Empty weight trend | Weeg je een paar keer per week om je trend te zien. | Weigh in a few times a week to see your trend. |
| Chart titles | Volume per week · laatste 8 weken · Deze week tot nu · Gewicht · 6 weken | Volume per week · last 8 weeks · This week so far · Weight · 6 weeks |
| VoiceOver, bars | Volume per week, laatste 8 weken. Deze week tot nu 8.240 kilo, 3.860 kilo minder dan vorige week. Hoogste week: week 45, 12.400 kilo. Gemiddeld 10.500 kilo. | Volume per week, last 8 weeks. This week so far 8,240 kilos, 3,860 kilos less than last week. Highest week: week 45, 12,400 kilos. Average 10,500 kilos. |
| VoiceOver, trend | Gewicht, 6 weken: van 82,4 naar 81,1 kilo, 1,3 kilo minder. | Weight, 6 weeks: from 82.4 to 81.1 kilos, 1.3 kilos less. |
| VoiceOver, ring | Calorieën: 1.460 van 2.300, nog 840. / Calorieën: 1.460. Geen calorie-doel ingesteld. / Calorieën: 2.420 van 2.300, 120 boven je doel. | Calories: 1,460 of 2,300, 840 left. / Calories: 1,460. No calorie goal set. / Calories: 2,420 of 2,300, 120 over your goal. |
| Ring labels | nog 840 kcal · 120 boven doel · Geen calorie-doel · Doel instellen › · Nog niets gelogd | 840 kcal left · 120 over goal · No calorie goal · Set a goal › · Nothing logged yet |
| Macro card | Je voeding vandaag · Eiwit · Koolh. · Vet · Alle doelen | Your nutrition today · Protein · Carbs · Fat · All goals |
| Progress overview | Recente records · Hardlopen en fietsen · deze maand | Recent records · Running and cycling · this month |

Numbers follow the locale (`nl-NL`: 8.240 and 2,5; `en-GB`: 8,240 and 2.5).

## Screens (before → after)

| Screen | After |
| --- | --- |
| Home (APP-1225) | Title in `text`; "Deze week" summary card; one primary pill "Activiteit starten"; "Recente activiteiten" as typed activity rows. Empty week: the what's-missing card instead of zero tiles. |
| `/summary` (APP-1226) | Title in `text`; record card on top; tiles neutral, volume with a delta; "Sinds vorige keer" per exercise. |
| Nutrition day (APP-1228 PR 2) | Ring with arc and "nog 840 kcal"; macros on one line; carbs without a target have no bar. No calorie goal: dashed ring and "Doel instellen ›". |
| Progress (APP-1222) | Overview instead of a picker: volume per week, recent records, weight, running and cycling; every card taps through. New account: each card says what's missing. |
