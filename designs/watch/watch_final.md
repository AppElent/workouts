# Apple Watch: final design (APP-1103)

Foundry on the Apple Watch: a native SwiftUI companion app with complications,
so a Strength Session can be followed and logged from the wrist. Managing
(routines, exercises, nutrition) stays on the phone and the web.

- **Study:** [watch_final.html](watch_final.html) (visual reference), deciding
  round: [round 1](watch_round1.html). Local HTML study, not a canvas.
- **Approved:** 4 December 2026, "Goedkeuren" with choices 1A–6A and the data
  model below, by the Head of Engineering on Eric's delegation.
- **Precedent:** Gather Watch (APP-646, `~/Developer/gather/designs/watch/README.md`,
  contract `docs/contracts/watch-api.md` in Gather). Reuse its shell, pairing,
  outbox and refusal rules unless this file says otherwise.
- **Look:** watch always black (watchOS); Foundry lime `#c8f73c` only for
  actions, progress and rest; numerals in SF Rounded, tabular. Rows `#1d201b`,
  controls `#262a23`, muted text `#9ba095`, danger `#ff6b6b`, warn `#fbbf24`
  (dark palette in `apps/mobile/src/theme/palette.ts`). Touch targets ≥ 44 pt.

## Decisions

| # | Question | Chosen |
| --- | --- | --- |
| 1 | What belongs on the wrist (MVP) | **Training** (active session, log a set, rest) and **Vandaag** (nutrition left today, this week). Run/Ride follows in phase 2 as a third row. |
| 2 | HealthKit | **Not in the MVP.** Phase 2 adds an HKWorkoutSession for strength and Run/Ride (heart rate, Activity rings, app stays frontmost). |
| 3 | Complications and widgets | **Three:** Rust/sessie in the Smart Stack (the existing iPhone Live Activity, given a small layout), **Over vandaag** (kcal ring, protein), **Deze week** (sessions, volume, run/ride). |
| 4 | Minimum watchOS | **watchOS 11** (as Gather; Series 6 and later). |
| 5 | Offline logging | **The watch keeps logging.** A set made offline counts locally as "wacht" and goes out in order when back online; rest keeps running. This deviates from the phone, where an offline set fails. |
| 6 | Finish on the watch | **Yes**, with one confirmation; the recap is on the iPhone. |

Direction: a **module list** as in Gather, except that the app **opens straight
into a running Strength Session**; "‹ Foundry" leads to the list. On return
without a session it reopens on the last used module.

## Screens and states

Copy is Dutch here; the build adds English through the message catalogues.

### Shell

| State | Content |
| --- | --- |
| Module list | Title "Foundry". Rows: Training ("Push A · 4 oefeningen", the last used routine) and Vandaag ("Nog 1.840 kcal · 112 g eiwit"), tile + one-line summary. |
| List during a session | Training row becomes the session: "Push A", "Bezig · 24:10 · rust 0:48" in lime, row tinted `#283116`. |
| Not paired | "Open Foundry op je iPhone" / "Dan koppelt je watch vanzelf." No input. |
| Pairing | Spinner, "Koppelen…" / "Je iPhone stuurt de gegevens." |
| Key revoked | "Deze watch is ontkoppeld" / "Koppel opnieuw in Foundry op je iPhone, bij Profiel › Apple Watch." Local copy and outbox wiped. |
| Error (no copy) | "Niet bijgewerkt" / "Foundry is niet bereikbaar en er is nog geen kopie op deze watch." Button "Opnieuw". With a copy, modules show it with the offline line instead. |
| Large text (AX sizes) | Tiles drop, summaries shorten to one line, rows grow. |

### Training

| State | Content |
| --- | --- |
| No session: start | "‹ Training". Routines in the phone's order with exercise count and last day ("4 oefeningen · ma"), then "Lege sessie". Tap starts at once. Offline: "Starten kan alleen online". |
| Next set (Now) | Overline "BANKDRUKKEN · SET 3/4", big "80 kg × 8", set dots (done lime, current white), lime pill "Log set". One tap logs the planned set. Tap the numbers to adjust. Swipe up: all exercises. Mirrors the phone's Now card. |
| Adjust with the Crown | "‹ Annuleer". Two fields, kg and reps; the focused one has a lime border; the Crown steps by the exercise's increment with a haptic per step; tap the other field to switch. Hint "Draai de Digital Crown · stap 2,5 kg". "Log set". |
| Rest | Overline "Rust", lime ring counting down, "1:12", buttons "+30 s" and "Klaar". "Hierna: 80 kg × 8" under the ring when it fits (45 mm+). At the end: a wrist tap and the next set. Rest length is the session's default rest. |
| Rest over | Lime overline "Rust voorbij · 0:22" counting up, above the next set. Same wording as the Live Activity. |
| All exercises | "‹ Push A". Rows with a check (done lime with tick, open ring, current tinted), "4/4 · 80 kg", "1/3 · 40 kg × 10". Tap picks the exercise. "+ Oefening" picks from recent exercises (no search on the wrist). "Afronden" at the bottom. |
| Ad hoc exercise | No plan: fields start at last time ("Vorige keer: 8 · 7 · 6"); bodyweight load is "kg extra". |
| Offline set | Dashed warn ring, "Set 4 · 80 kg × 8" / "Wacht op verbinding"; footer "Offline · 2 sets wachten". Rest runs. |
| Finish | "Push A afronden?" / "14 sets · 5.320 kg. De samenvatting staat op je iPhone." Lime "Afronden". With open planned sets: "2 geplande sets niet gedaan". Refused offline or with waiting sets: "Eerst 2 sets versturen". |
| Finished elsewhere | "Push A is afgerond" / "Op je iPhone. 14 sets · 48 min." "OK" returns to the list. Also for a cancelled session. |
| Refused set | Danger banner "Set niet opgeslagen" with the reason (for example "Sessie bestaat niet meer"); the set returns to open; "Verwijder". Only final refusals; `watch:failed` retries by itself. |

### Vandaag

| State | Content |
| --- | --- |
| Default | Orange kcal ring "1.840 kcal over", "112 g eiwit over", "460 van 2.300 kcal"; row for the routine not done longest ("Push A · Laatst ma · 4 oefeningen") with lime "Start"; footer "Deze week 2 sessies · 1 run". Read only. |
| Over goal | Ring in danger, "+210 kcal te veel", "Eiwit gehaald". Done-today routine row ("Benen · Vandaag gedaan · 52 min"). |
| No goals | "Nog geen voedingsdoel" / "Stel je doelen in op je iPhone, bij Voeding › Doelen." Without routines the start row becomes "Lege sessie". |

### Complications and Smart Stack

| Complication | Families | Content |
| --- | --- | --- |
| Over vandaag | accessoryCircular, accessoryRectangular | Circular: kcal left as a ring ("1840 KCAL"). Rectangular: "OVER VANDAAG", "1.840 kcal", "112 g eiwit". |
| Deze week | accessoryRectangular | "DEZE WEEK", "3 sessies", "18.240 kg · 1 run 8,2 km". |
| Start | accessoryCircular | Foundry glyph; opens the session or the list. |
| Rust/sessie | Smart Stack (Live Activity, `.small` supplemental family) | "Push A 24:10", "Rust 1:12" in lime, "Hierna: Bankdrukken 80 kg × 8". Tap opens the watch app in the session. |

Complications refresh after every change on phone or watch and hourly.

### iPhone: Profiel › Apple Watch

| State | Content |
| --- | --- |
| Paired | Green tile "Gekoppeld", "Apple Watch van Eric · vandaag 07:42" (`lastSeenAt`). Section "Op de watch": switches Training, Vandaag. Section "Training": switch "Tik bij einde rust"; help "De rust op de watch volgt de standaardrust van de sessie." Red "Ontkoppelen" with a system confirmation. |
| Not paired | "Niet gekoppeld" / "Installeer Foundry op je watch via de Watch-app." "Opnieuw koppelen" only after Ontkoppelen. |
| No Apple Watch | Profile hides the row. |

Both appearances follow the phone's light and dark schemes.

## Data model (approved)

New table `watchDevices`:

| Field | Type | Notes |
| --- | --- | --- |
| `userId` | `v.string()` | Clerk subject, as every Foundry table. |
| `keyHash` | `v.string()` | SHA-256 of the key `fw_` + 64 lower-case hex (256 random bits). The key is returned once and never stored or logged. |
| `installId` | `v.string()` | The watch app's own id; pairing again replaces the row. |
| `sessionId` | `v.optional(v.string())` | Clerk session of the pairing iPhone; the row goes when that session ends. |
| `createdAt` | `v.number()` | |
| `lastSeenAt` | `v.optional(v.number())` | Written at most hourly. |

Indexes: `by_key_hash` [`keyHash`], `by_user` [`userId`], `by_user_and_install`
[`userId`, `installId`]. No `revokedAt`: revoking deletes the row. At most ten
per person, least recently seen goes first. Existing data does not change; no
migration. Account deletion (including the account portal, APP-482) and Clear
test data delete the rows; the export leaves them out.

Idempotency: `set.log` uses the existing `strengthLogReceipts` per
`operationId`. `operationReceiptKind` gains `"watchSession"` for session start
and finish. No other new table.

## Watch API

On the `.convex.site` origin, `Authorization: Bearer <key>`, JSON,
`cache-control: no-store`. Every call resolves key and person again in the
transaction that reads or writes.

| Route | Answer |
| --- | --- |
| `GET /watch/v1/home` | Module summaries and complication data: active session (name, start), nutrition left today, this week. |
| `GET /watch/v1/session` | The active Strength Session: exercises, Planned Sets, logged Sets, increment per exercise, last time. `null` without one. |
| `GET /watch/v1/routines` | Routines in the phone's order with last done, plus recent exercises for "+ Oefening". |
| `POST /watch/v1/changes` | 1–50 changes, each its own transaction: `session.start` (routineId or empty), `set.log`, `exercise.add`, `session.finish`. A result per change; only `watch:failed` is sent again. |

Pairing: `watch.pair`, `watch.revoke`, `watch.forgetSession` as Convex
mutations from the iPhone app; connected apps and MCP cannot pair. Handoff by
WatchConnectivity application context:
`{ deviceKey, siteUrl, units, defaultRestSeconds, locale }`, or
`{ unpaired: true }`. Default rest travels this way, without a schema change.
A 401 or 403 wipes key, copy and outbox on the watch. Limits as Gather: 60
requests a minute per watch, 20 pairings an hour per person.

## Build constraints

- Native target via `@bacons/apple-targets`, per variant, beside the existing
  `expo-widgets` target and in app group `group.${id}`. Give it an icon
  (APP-1100), the app's build number (APP-464), and include `targets/**` in the
  runtime fingerprint (APP-659). A new target needs a new build, not an OTA.
- The Live Activity's props (`live-activity-props.ts`) stay the single session
  model; the watch adds a small-family layout only.
- Offline queueing (choice 5A) and finishing on the watch (6A) change
  `docs/contracts/training.md` in the build that ships them.

## Open runtime questions

- Does watchOS 11 keep the app frontmost long enough between sets without a
  workout session? If not, phase 2 HealthKit moves forward.
- Crown step size for machines without a known increment (default 2,5 kg / 5 lb).
- How the phone's Now card and the watch agree when both log at once (the
  contract's "a set logged elsewhere fills the first open set" applies).

## Build order

Spike (target per variant, key reaches the watch, watch draws the active
session) → watch API and pairing → shell and iPhone settings → Training →
Vandaag → complications and Smart Stack → phase 2 HealthKit.
