# Apple Watch phase 2: final design (APP-1184)

Heart rate and Activity rings during a Strength Session, and recording a Run or
Ride on the watch. This extends the [approved watch design](watch_final.md)
(choice 2A: "Phase 2 adds an HKWorkoutSession for strength and Run/Ride"). Where
this file says nothing, `watch_final.md` still holds.

- **Study:** [healthkit_final.html](healthkit_final.html) (visual reference),
  deciding round: [round 1](healthkit_round1.html). Local HTML study.
- **Approved:** 18 December 2026, "Goedkeuren" with choices 1A–4A, by Eric
  (Helm answer `j570hgv2dzs6as19v6ctf2f6n18ma9as`).
- **Look:** as `watch_final.md`. Heart rate uses the white heart glyph and SF
  Rounded numerals. Nothing new in the palette.
- **Out of scope:** GPS routes and maps, training plans, intervals, automatic
  pause, and storing active energy in Foundry.

## Decisions

| # | Question | Chosen |
| --- | --- | --- |
| 1 | Distance and route | **The distance the watch measures itself.** No route and no location permission. Outdoor accuracy is measured on a real watch first (APP-1818). If it is clearly off, this choice comes back to Eric. |
| 2 | Apple workout during strength | **Starts by itself** when a running Strength Session is open on the watch. It can be switched off on the iPhone ("Hartslag en ringen"). A session started on the phone counts from the moment the watch app opens. |
| 3 | Heart rate stored in Foundry | **Only the average of a Run or Ride**, in the existing `enduranceActivityDetails.averageHeartRate`. Strength heart rate shows on the watch and is then only in Apple Health. |
| 4 | Pause and stop | **A Pause button under the figures**, then "Ga door" or "Stop". Stopping takes two taps. There is no hidden swipe page. |

## Screens and states

Copy is Dutch here; the build adds English through the message catalogues.

### Run and Ride

| State | Content |
| --- | --- |
| Module list | Third row "Run & Ride", summary from the existing week summary ("1 run · 8,2 km deze week"). Without activities: "Start een run of ride". |
| Choose and start | Hardlopen Buiten, Hardlopen Binnen, Fietsen Buiten, Fietsen Binnen. The last one used is at the top. One tap starts it, with a wrist tap. This also works offline. |
| Running · Run | Title "Run", then time, distance in km, pace in /km (average over the whole Run without pauses, as on the iPhone), and heart rate in bpm. "Pauze" below. |
| Running · Ride | As Run, with speed in km/u instead of pace. |
| Wrist down | Always On: dimmed, whole minutes, no button. Everything returns when the wrist is raised. |
| Paused | Time and distance stand still. "Ga door" (lime) and "Stop". No automatic pause. |
| Save | "‹ Verder" returns to the pause. "RUN BEWAREN?", distance ("Tik om aan te passen"), time and pace, average heart rate. "Wis" and "Bewaar". |
| Adjust distance | "‹ Annuleer", "AFSTAND", the Crown steps by 0.05 km, "Klaar". For a treadmill or an indoor bike. The change applies in Foundry only; Health keeps the measured distance. |
| Saved | "Run bewaard" / "8,20 km · 41:06. Je vindt hem ook op je iPhone." "OK" returns to the list. Details are edited on the iPhone. |

### When things go differently

| State | Content |
| --- | --- |
| Offline | "Run bewaard op je watch" / "Gaat naar Foundry zodra er verbinding is." The Run waits in the same outbox as sets. The list shows "Offline · 1 activiteit wacht". |
| No heart rate | A loose strap or no read permission. Apple does not tell an app which of the two it is. After 30 seconds "Geen hartslag" shows once, and the figure is "– –". |
| No distance | Foundry saves a Run or Ride only with a distance above zero. Save shows a dashed "Vul afstand in" / "Niet gemeten", and "Bewaar" stays disabled until a distance is entered. For an indoor Ride this is the normal step. |
| Confirm clearing | "Run wissen?" / "Hij komt niet in Foundry en niet in Gezondheid." "Wis". "‹ Terug" keeps the Run. |
| Another app takes over | Warn banner "Gestopt door een andere workout". What was recorded can be saved or cleared. A watch runs one workout at a time. |
| Strength Session running | "Push A loopt nog" / "Rond die eerst af. Daarna kun je een Run starten." "Naar Push A". If a Strength Session starts on the phone during a Run, the Run comes first. |
| Refused by Foundry | Danger banner "Run niet in Foundry" with the reason. "Hij staat wel in Gezondheid." "Wis" and "Pas aan". This shows after a refusal, or after five failed attempts, when the button reads "Opnieuw". Unlike a set, a Run never leaves the outbox silently. |
| Unpaired with a Run waiting | "Deze watch is ontkoppeld" / "1 run was nog niet verstuurd. Hij staat in Gezondheid. Koppel opnieuw op je iPhone, bij Profiel › Apple Watch." Unpairing still wipes the outbox. |
| Small watch (41 mm) | The same four figures. After a crash the app reopens in the running Run. |
| Large text | Time and distance first. Pace and heart rate follow below, and the Crown scrolls. |

### Strength with heart rate

| State | Content |
| --- | --- |
| Next set | As now, with heart rate on the free line. Nothing else changes. |
| Rest | Heart rate inside the rest ring, so you see yourself recover. |
| No heart rate | No permission, switched off, or another workout is running: exactly today's screen. Logging always works. |
| Finish | "Push A afronden?" / "14 sets · 5.320 kg · gem. hartslag 118. Samenvatting op je iPhone." Finishing also stops the Apple workout and saves it to Health. Cancelling the session discards it. |
| Finished elsewhere | Today's screen. The Apple workout stops at the session's end time and is saved, or discarded if the session was cancelled. Offline this happens once the watch is back online. |
| Forgot to finish | After 60 minutes without a set only the Apple workout stops, with the last set as its end time. The session stays open, and a new set starts a new workout. The screen shows "Workout gestopt". |

### Health permission

| State | Content |
| --- | --- |
| Explanation first | Shown at the first Run, Ride or Strength Session on the watch: "Hartslag en ringen" / "Foundry leest je hartslag en afstand, en bewaart je training in Gezondheid." One button, "Ga verder", that always leads to Apple's request, as Apple requires. Refusing happens there. |
| watchOS request | Apple's screen. Foundry asks to write workouts, active energy and distance, and to read heart rate, active energy and distance: nothing about weight, sleep or medical data. |
| Refused · Run and Ride | Write access refused: "Foundry mag geen workouts bewaren" / "Zet Workouts aan voor Foundry in de Gezondheid-app op je iPhone." "Opnieuw". A Run cannot run reliably without it; logging on the iPhone still works. |
| Refused · strength | No message and no repeated request. The session works as now. |

### iPhone · Profiel › Apple Watch

- A new module row "Run & Ride", and the switch "Hartslag en ringen" (on by
  default).
- With the switch off, the watch asks for no permission during strength and
  starts no Apple workout there. Run and Ride still show their heart rate.

## Data and API

- **No new table or field.** Run and Ride use the existing `activities` and
  `enduranceActivityDetails` tables, including `averageHeartRate`. Strength
  heart rate and active energy are never stored in Foundry; active energy does
  not change the nutrition goal.
- **New `/watch/v1` change kind `activity.log`**: sport, start, moving duration,
  distance above zero, indoor or outdoor, and an optional average heart rate.
  It goes through the same validation as a Run or Ride logged on the phone.
  Dedupe uses the existing `operationReceipts` kind `watchChange`, and the
  change key also becomes the activity's `clientEntryId`.
- **Outbox:** an `activity.log` is never dropped silently, unlike a set (see
  "Refused by Foundry").
- **Switches** travel in the pairing context like the existing settings, on by
  default. Without the iPhone nearby the last received value applies.
- **HealthKit entitlement** is on the watch target only. APP-1220 adds the
  iPhone entitlement, and its import skips workouts whose source bundle id
  starts with `com.appelent.foundry` (the watch app is
  `com.appelent.foundry*.watchkitapp`).
- Deleting a Run in Foundry leaves it in Health, and the other way round.
- **Contracts:** `docs/contracts/endurance.md` and `docs/contracts/watch-api.md`
  change with APP-1814: recording and saving offline on the watch is allowed,
  while GPS routes and plans stay out.
- **Privacy:** the average heart rate reaches the Foundry server, so the privacy
  statement and the App Store privacy label are updated before release
  (APP-1815).
- **Release order:** the server ships before a watch build that sends
  `activity.log`.

## Build

| Issue | Content | Risk |
| --- | --- | --- |
| APP-1813 | HealthKit on the watch, permission, the Apple workout during strength, and the iPhone switch. | high |
| APP-1814 | `activity.log`, the outbox rule, contracts and tests. | med |
| APP-1818 | Run and Ride screens, after the real-watch distance measurement. Blocked by APP-1813 and APP-1814. | high |
| APP-1815 | Privacy statement and App Store privacy label. | med |

## Sources and open measurements

Apple: [Running workout sessions](https://developer.apple.com/documentation/healthkit/running-workout-sessions)
(one session at a time, the app stays frontmost, `recoverActiveWorkoutSession`,
`HKLiveWorkoutDataSource`) and
[Authorizing access to health data](https://developer.apple.com/documentation/healthkit/authorizing-access-to-health-data)
(refused read access is not visible to the app; refused write access is).

Still to measure on a real watch: outdoor distance without location permission
(APP-1818) and battery use per hour (APP-1813).
