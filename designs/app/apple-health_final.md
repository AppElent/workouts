# Apple Health import, best efforts and weekly goal

Issue: [APP-1220](https://linear.app/appelent/issue/APP-1220). Status: approved by Eric on 18 Dec 2026 (design and data model, choices 1A–5A). Round 1: [apple-health_round1.html](apple-health_round1.html).
Screens: [apple-health_final.html](apple-health_final.html), PNGs in [apple-health_final/](apple-health_final/).

## Choices

Eric chose A for every choice; the screens show A.

| # | Question | A | B |
| --- | --- | --- | --- |
| 1 | New activities after the first review | Import when the app opens | Review every time |
| 2 | Pace line | Own chart under distance, same weeks | Over the bars, second scale |
| 3 | Fastest 5 km and 10 km | Average pace of whole runs of at least that distance | Converted 5 km or 10 km time |
| 4 | Weekly goal | One per sport | One total |
| 5 | Remembering what was imported | Ledger table `healthImports` | `externalId` on each record plus a tombstone table |

## Import (phase 1)

- **Entry:** Profile › Preferences › Apple Health, iPhone only, value On or Off. On iPhone, the empty Running, Cycling and Body states link to it. Android and web have no row and no link, but show imported data.
- **Order:** explanation, the iOS permission sheet, review, save. Closing the review saves nothing and leaves the import off.
- **Review:** the last 90 local days, everything checked except likely duplicates. A duplicate overlaps in time with a Foundry activity of the same sport, or with another Health workout of the same sport. Of overlapping Health workouts, the Apple Watch one stays checked. The reason is on the row.
- **Skipped:** workouts Foundry wrote itself (source bundle id starts with `com.appelent.foundry`), workouts without distance (counted under the list), and sports other than running and cycling.
- **Weight:** the earliest measurement of each local day, one review row for all days.
- **After the review:** on app open Foundry queries from the last check minus 7 days. "Check now" queries 90 days. No background delivery. A likely duplicate is not imported automatically; "Check now" shows it in a review.
- **Off:** turning a switch off keeps what was imported. The on/off state and last check are stored per device and per account. A new iPhone starts with the review; items already seen do not appear.
- **Edits and deletes:** an imported activity can be edited, and a later import never overwrites it. Deleted in Foundry stays deleted. A change or delete in Health is not followed.
- **Nothing found:** iOS does not tell an app whether read access was denied, so the screen names both causes.

### States

| State | Screen |
| --- | --- |
| Off, nothing found, on, partial failure | 2, 4, 5, 6 |
| Reading Health, loading | Review with the standard skeleton rows; the button is disabled |
| Saving | Button shows "Importeren…" and is disabled; closing is blocked until the batch ends |
| Offline before saving | Review stays readable; the button is disabled with the standard offline line |
| Weekly goal invalid (empty, 0, over 1000, decimals) | Bewaar is disabled and the help line names the range; decimals are rounded down on entry |
| Automatic import fails | Silent; the Apple Health screen shows the last successful check, the next open retries |
| Health not available (iPad without Health) | No row in Profile |

Large text: the XXXL screenshots show that rows wrap and values move under their label.

Agreed deviation from the design-studies standard: Reading, Saving, Offline and Weekly goal invalid are described here, not drawn, because they reuse the standard skeleton rows, disabled button and offline line unchanged. The build PRs attach screenshots of them as evidence.

## Progress (phase 2)

- **Weekly goal:** whole kilometres, 1 to 1000, per sport, current week only. No goal: the total and "Weekdoel instellen". Reached: full bar and "Doel gehaald". Older weeks show no goal, because a goal has no history.
- **Pace line:** per week, total duration divided by total distance over that week and the three before it. The query reads 21 extra days. A window without activities is a gap. Fewer than two weeks with activities: no line, one explaining sentence. Runs use pace (higher is faster), rides use km/h.
- **Best efforts:** best average pace among runs of at least 5 km and at least 10 km, and the longest ride. Computed when read, never stored, so an edit or delete corrects it. The badge needs at least two qualifying activities. A tie goes to the earliest.

## Copy

| Key | NL | EN |
| --- | --- | --- |
| Row, title | Apple Gezondheid | Apple Health |
| Intro | Haal runs, ritten en je gewicht op uit Apple Gezondheid, zodat je ze niet zelf hoeft te loggen. | Bring in runs, rides and your weight from Apple Health, so you don't have to log them yourself. |
| Data note | Je kiest eerst zelf wat je importeert. Wat je importeert, hoort bij je Foundry-account: het staat ook op het web, in je export en in apps die je aan Foundry koppelt. Foundry schrijft niets naar Gezondheid. | You choose what to import first. What you import belongs to your Foundry account: it also appears on the web, in your export and in apps you connect to Foundry. Foundry writes nothing to Health. |
| Review title | Controleren | Review |
| Duplicate, own log | Lijkt op een run die je zelf hebt gelogd | Looks like a run you logged yourself |
| Duplicate, Health | {bron} · zelfde run als die van je Apple Watch | {source} · same run as the one from your Apple Watch |
| No distance | {n} activiteiten zonder afstand kunnen niet mee. | {n} activities without distance can't be imported. |
| Import | Importeer {n} items | Import {n} items |
| Nothing found | Niets gevonden in Gezondheid | Nothing found in Health |
| Partial | {n} van {m} items opgeslagen | {n} of {m} items saved |
| Delete | Deze activiteit verdwijnt uit je geschiedenis en komt niet terug bij een volgende import. In Apple Gezondheid blijft hij staan. | This activity is removed from your history and won't return with a later import. It stays in Apple Health. |
| Weight not counted | telt niet mee, je eigen meting gaat voor | not counted, your own entry comes first |
| Goal | Weekdoel · Nog {n} km · Doel gehaald | Weekly goal · {n} km to go · Goal reached |
| Line | Tempo over 4 weken · Snelheid over 4 weken | Pace over 4 weeks · Speed over 4 weeks |
| Best | Snelste run van 5 km of meer · Langste rit | Fastest run of 5 km or more · Longest ride |
| Badge | Snelste 5 km of meer | Fastest 5 km or more |
| iOS prompt | Foundry leest je runs, ritten, hartslag en gewicht om ze in je logboek te zetten. | Foundry reads your runs, rides, heart rate and weight to add them to your log. |

## Data model

Two new tables, three new optional fields. No existing field changes, so there is no migration or backfill and older app versions keep working.

```ts
// Phase 1
healthImports: defineTable({
  userId: v.string(),
  key: v.string(), // workout: "workout:<HealthKit UUID>"; weight: "weight:<YYYY-MM-DD>" (see "Weight per day")
}).index("by_user_key", ["userId", "key"]),

activities:               source:       v.optional(v.literal("appleHealth"))
bodyMetrics:              source:       v.optional(v.literal("appleHealth"))
enduranceActivityDetails: maxHeartRate: v.optional(v.number()) // read-only, set by the import

// Phase 2
enduranceGoals: defineTable({
  userId: v.string(),
  sport: enduranceSport,
  weeklyDistanceMeters: v.number(),
}).index("by_user_sport", ["userId", "sport"]),
```

- **Ledger:** a row means "seen": imported, or unchecked in the review. It is written in the same transaction as the record. Deleting an activity or weigh-in leaves the row, so the item cannot return and the existing delete mutations do not change. The key is stored, not the content.
- **Weight per day:** the key is the day and not the sample's UUID. Otherwise, deleting a weigh-in would bring in the next measurement of that day. The day comes from the sample's own time zone (`HKMetadataKeyTimeZone`) when Health stores one, otherwise the reading iPhone's zone. Foundry stores no account time zone, so two iPhones in different zones can file a measurement near midnight under two days; the result is at most one extra weigh-in, which can be deleted. Accepted for phase 1.
- **`source` absent** means logged by hand. It is set by the import only and cannot be edited.
- **`clientEntryId`:** an imported activity uses its ledger key (`workout:<uuid>`), so the existing idempotency index also rejects a second insert.
- **`maxHeartRate`:** shown on the detail screen, not editable and not added to `editableFields`; an edit keeps it.
- **Same-day weight:** both records stay. One rule in `packages/core` decides: on the same day, a manual row with a weight wins over a Health one; a manual row with only body fat or measurements does not hide it. The Convex `bodyMetrics.latest` and `list` queries apply the rule on the server, so connected apps and the latest weight for bodyweight exercises get it too; Body and the trend read those queries.
- **Server checks:** the import mutation requires the signed-in account, takes at most 50 items, applies the limits of the existing create mutations, and skips keys already in the ledger. A retry is safe.
- **Export and deletion:** `enduranceGoals` and the new fields are exported. `healthImports` is bookkeeping (`export: false`) and is removed with the account.
- **Test-data reset:** Load and Clear remove `healthImports` with the other personal records (it is not a `preference`), so a later "Check now" may offer Health items again in a review. Phase 1 adds this line to [test data](../../docs/contracts/test-data.md).
- **Against option B:** B needs an `externalId` and index on two tables, a third table for deleted items, and changes to two delete mutations.

## Platform

- Library: `@kingstinct/react-native-healthkit` with `NSHealthUpdateUsageDescription: false` and `background: false`. It brings `react-native-nitro-modules` into the app.
- Needs a new app build, the HealthKit capability on the phone's App ID, and an update of the privacy policy and App Store privacy answers.
- The watch target has its own HealthKit entitlement in [APP-1184](https://linear.app/appelent/issue/APP-1184). Neither issue blocks the other.

To prove on a device in phase 1: workout UUIDs are the same on two iPhones that sync Health through iCloud. If not, the overlap check is what prevents duplicates.

## Build split

| Phase | Work | Blast radius |
| --- | --- | --- |
| 1, [APP-1812](https://linear.app/appelent/issue/APP-1812) | ADR 0019, contracts, HealthKit dependency, schema, import, source labels, weight rule | high |
| 2, [APP-1816](https://linear.app/appelent/issue/APP-1816) | Weekly goal, pace line, best efforts (mobile and web) | med |
| 3, optional, [APP-1817](https://linear.app/appelent/issue/APP-1817) | Splits per kilometre | decide after phase 1 |

## Bindings

`apps/mobile/src/features/profile/profile-screen.tsx`, `training/endurance/endurance-progress.tsx`, `training/endurance/endurance-detail-screen.tsx`, `training/activity/activity-row.tsx`, `training/progress/body-metrics-panel.tsx`, `src/components/progress/BodyMetricsPanel.tsx`, `convex/enduranceActivities.ts`, `convex/activities.ts`, `convex/bodyMetrics.ts`, `convex/lib/personalData.ts`. Row, card, chart and badge styles come from [cards-charts_final](cards-charts_final.md).

Sources: the issue, the shipped screens above, Apple's HealthKit authorization documentation and the library's README. Values on the screens are made up. The five rides on the review screen all fall in one week, which is why Fietsen shows no speed line.
