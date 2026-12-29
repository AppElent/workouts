# Weekly check-in and one-tap weigh-in: final design (APP-1221)

Foundry estimates energy expenditure from intake and body weight. A weekly
check-in proposes a calorie goal for a chosen weekly rate, and a weigh-in takes
one field and one tap.

- **Study:** [check-in_final.html](check-in_final.html)
  ([screenshot](check-in_final/study.png)). Local HTML study; runtime tokens
  from `apps/mobile/src/theme/palette.ts`; card, delta and accent rules from
  [cards-charts_final](../app/cards-charts_final.md). Example data: Friday
  1 January 2027.
- **APP-2238 evidence:** [web, Dutch, dark](check-in_final/app-2238/web-nl-desktop.png),
  [web, English](check-in_final/app-2238/web-en-desktop.png),
  [web, sparse and unsteady](check-in_final/app-2238/web-nl-states.png),
  [web at phone width](check-in_final/app-2238/web-nl-phone.png),
  [iOS Home weigh-in](check-in_final/app-2238/ios-nl-home.png),
  [iOS weekly review at large text](check-in_final/app-2238/ios-nl-week-large.png),
  [iOS First Run](check-in_final/app-2238/ios-nl-first-run.png).
- **Decided by:** the owner under the factory's Decisions rule (one clear
  direction; no choice that is hard to change later), 25 December 2026.
- **Data model:** see [ADR 0021](../../docs/adr/0021-energy-balance-from-intake-and-weight.md).

## Decisions

| # | Question | Chosen |
| --- | --- | --- |
| 1 | Where the card lives | **Home** (after Next up, before "This week"), only when the check-in is ready and not yet applied for next Monday; **weekly review** of the current week, above the period summary, in every state. |
| 2 | Goal rate | A segmented control on the card: −0.5 kg, −0.25 kg, Maintain, +0.25 kg a week. Saved to the account; the default is Maintain. |
| 3 | Low days | A complete day under half the average intake is flagged. "Don't count them" marks those days not complete; nothing is excluded silently. |
| 4 | Accept | One pill, "Apply from Mon 4 Jan". It writes a goal version from next Monday with the energy goal replaced and every other goal kept. |
| 5 | Weigh-in | An inline number field with Save, in the "This week" card on Home while today's weigh-in is missing, and in the check-in card while weigh-ins are missing. No sheet. |
| 6 | Complete days | In the weekly review's day rows: "· not counted" on an unmarked day, and a long-press action "Don't count in expenditure" / "Count in expenditure". |
| 7 | Web (APP-2238) | The same card on the web dashboard, above the training sections, in every state. Native radios for the rate; the weigh-in accepts a comma. No new study: it follows this one with web tokens. |
| 8 | First Run (APP-2238) | An optional "Goal per week" segmented control on the first-run sheet, Maintain shown by default; a choice saves at once, skipping saves nothing. |
| 9 | Narrow phones (APP-2238) | The weigh-in label sits above the field, not in it. At large text the overline stacks "Weekly check-in" over "last 3 weeks". |

## Rules

- Window: the 21 days before today. Today never counts.
- A complete day is a past day with at least one Diary Entry that the person has not unmarked.
- The check-in needs 10 complete days and 4 weigh-in days in the window; otherwise it says what is missing.
- Weight: one weight per local day (a hand-logged weight beats an Apple Health one on the same day), a least-squares line through them; the trend is that line's value on the last day and its slope per week.
- Expenditure = average intake on complete days − slope × 7,700 kcal/kg. Proposed goal = expenditure + rate × 7,700 / 7, rounded to 10 kcal, never below 1,200 kcal.

## Copy (NL / EN)

| Key | NL | EN |
| --- | --- | --- |
| Overline | Wekelijkse check-in · 11 dec – 31 dec (the window's dates, APP-2241) | Weekly check-in · 11 Dec – 31 Dec |
| Estimate | Je verbruik · 2.540 kcal per dag | Your expenditure · 2,540 kcal a day |
| Trend | Gewicht (trend) 81,2 kg · ▼ 0,4 kg per week | Weight trend 81.2 kg · ▼ 0.4 kg a week |
| Basis | Op basis van 14 complete dagen en 9 weegmomenten. | Based on 14 complete days and 9 weigh-ins. |
| Low days | 2 lage dagen (…) lijken onvolledig gelogd. Niet meetellen | 2 low days (…) look partly logged. Don't count them |
| Rate | Doel per week · −0,5 kg · −0,25 kg · Gelijk · +0,25 kg | Goal per week · −0.5 kg · −0.25 kg · Maintain · +0.25 kg |
| Proposal | Nieuw calorie-doel 2.270 kcal · nu 2.000 | New calorie goal 2,270 kcal · now 2,000 |
| Accept | Toepassen vanaf ma 4 jan | Apply from Mon 4 Jan |
| Promise | Je doelen veranderen pas als je op Toepassen tikt. | Your goals only change when you tap Apply. |
| Applied | ✓ Nieuw doel vanaf ma 4 jan · 2.270 kcal | ✓ New goal from Mon 4 Jan · 2,270 kcal |
| Sparse | Nog niet genoeg gegevens · Nog 4 complete dagen en 2 weegmomenten nodig om je verbruik te schatten. · Complete dagen 6 van 10 · Weegmomenten 2 van 4 | Not enough data yet · 4 more complete days and 2 more weigh-ins needed to estimate your expenditure. · Complete days 6 of 10 · Weigh-ins 2 of 4 |
| Sparse, weighed in today (APP-2241) | ✓ Gewicht van vandaag opgeslagen: 82,4 kg · Het telt vanaf morgen mee. De check-in gebruikt alleen hele dagen, tot en met gisteren. · Na het weegmoment van vandaag nog 10 complete dagen en 3 weegmomenten nodig om je verbruik te schatten. · Weegmomenten 0 van 4 · +1 morgen · when the weigh-ins are then enough: Na het weegmoment van vandaag heb je genoeg weegmomenten. Blijf hele dagen loggen. (+1 morgen only when tomorrow's window really gains a weigh-in day; the latest saved reading is shown) | ✓ Today's weight is saved: 82.4 kg · It counts from tomorrow. The check-in uses full days only, up to yesterday. · After today's weigh-in, 10 more complete days and 3 more weigh-ins needed to estimate your expenditure. · Weigh-ins 0 of 4 · +1 tomorrow · when the weigh-ins are then enough: After today's weigh-in you have enough weigh-ins. Keep logging full days. (Complete days are not projected, so nothing promises a ready estimate tomorrow.) |
| Unsteady (trend over 1.5 kg a week or expenditure over 6000 kcal) | Je gewicht springt te veel · Een recent weegmoment of een dag lijkt niet te kloppen, dus deze week komt er geen nieuw doel. Controleer je laatste gewichten en gelogde dagen. | Your weights jump too much · A recent weigh-in or day looks off, so there is no new goal this week. Check your latest weights and logged days. |
| Weigh-in | Gewicht vandaag · kg · Opslaan | Weight today · kg · Save |
| Day row | telt niet mee · Niet meetellen in verbruik · Wel meetellen in verbruik | not counted · Don't count in expenditure · Count in expenditure |

## Binds to

`packages/core/src/nutrition/energy-balance.ts`, `convex/energyBalance.ts`,
`apps/mobile/src/features/nutrition/check-in/`, Home's `WeekCard`
(`features/training/home/home-screen.tsx`), the weekly review
(`features/nutrition/week/week-screen.tsx`).
