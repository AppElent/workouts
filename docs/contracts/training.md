---
type: contract
description: Read when changing Training, Start activity, Strength Sessions, the set editor, Set Drafts, or strength references.
version: 3.4.0
status: current
---

# Training

A person starts an Activity, logs Sets against plans, and sees honest strength
references. Studies: [training](../../designs/app/training_final.html),
[start activity](../../designs/app/start-activity_final.html),
[session overview A](../../designs/app/session_round1.html),
[set editor and Krachtprofiel](../../designs/app/session_final.html).

## Behavior

### Training screen

- Start activity sits above compact routines; New sits beside the routine section;
  library rows follow (Exercises, WODs, History). Hosted Workouts are parked and
  have no row ([ADR 0018](../adr/0018-park-hosted-workouts.md)). One header menu
  holds the history shortcuts (all, strength, running, cycling); no header +.
- Tap a routine name to edit; a separate play button starts it. Row menu and long
  press expose Start, Edit, Delete. Swipe reveals Edit/Delete and never commits.
- A Routine requires a non-empty name (stored trimmed, up to 200 characters) and
  at least one Exercise. Each Exercise may appear at most once (by resolved
  exercise id), up to 50 Exercises and 500 total Planned Sets, keeping session
  start well under Convex document limits.
- A Strength Session holds at most 100 Exercises and 500 total Planned Sets
  (APP-2283), so a 50-row history page stays inside Convex's read limits. A
  write that grows a session past either cap is refused (`sessionTooLarge`,
  field `exercises` or `plannedSets`) on every path: planning, adding an exercise,
  logging a Set for a new exercise, Train now, repeat and starts. A session
  already past them from before the caps stays readable and can still be
  written as long as the write does not grow it.
- A WOD result's notes hold at most 10,000 characters (`WOD_NOTES_LENGTH`,
  APP-2283): `wodResults.log` and hosted score submissions refuse longer
  notes (`notesTooLong`, field `notes`); older, longer results stay readable,
  and a guest score stored before the cap stays claimable with its notes.
- Deletion confirms and explains that past sessions remain; a failed deletion keeps
  the row.
- The ActiveSessionBar stays in the shell accessory and shows only while the
  Train tab is selected. Starting another Strength
  Session offers to resume the active one. An unresolved active-session query is
  not evidence of none; keep the server race fallback.

### Rotation and Next up (APP-1224, APP-2210)

A Rotation is the person's routines in the order they train them
([design](../../designs/app/rotation_final.md),
[ADR 0020](../adr/0020-routine-rotation-row.md)). The phone and the web show
and edit it, the watch shows and starts the next routine, and MCP reads it
(`get_rotation`). Finishing on any client advances it.

- Train shows a Rotation row under the routines when there are routines: "{n}
  routines ›", or "Train your routines in order · Set up ›" without one. It
  opens the rotation editor: numbered rows (repeats allowed, up to 20), the next
  one marked, a row menu for Move up, Move down, Make next and Remove, swipe for
  Remove, an Add list of the person's routines (at 20 its rows are not buttons
  and its footer names the limit), and Clear rotation (confirms). Save sends
  the whole list and needs a connection; while it runs the list and the sheet
  are held, and a failed save keeps the edits. Cancel, swipe and Back close a
  clean editor at once and ask before discarding edits. Until the first edit,
  and again once edits are undone, the editor follows changes made elsewhere; a
  save over a rotation that changed since, or was cleared, is refused and the
  editor shows the current one.
- Next up shows on Home (after the active-session or Start card) and on Train
  (under Start activity) only with a rotation and while no session is active or
  might be: "Next up · 2 of 3", the routine, its suggested top set (the first
  exercise's heaviest next-load suggestion, else its planned load and reps),
  Start, and Skip. The top set comes only from positions the routine plans and
  from suggestions a session could plan (within the set limits, at least one
  rep, above zero load for a loaded exercise).
  Start begins a session from the routine; Skip needs a connection and moves
  one on, wrapping; a second tap right after a skip counts once, a card still
  showing a routine deleted elsewhere skips nothing, and a retry
  after a failed skip goes straight through.
- **Web** (APP-2210): Home (under Start session) and Train (under New session)
  show the same Next up card, with the same rules: hidden without a rotation and
  while a session is active or might be, Start opens the session, and Skip moves
  one on from the position and routine it showed; both are held while offline. Train's routine list
  ends with the same Rotation row; it opens the editor as a dialog: numbered rows
  with Move up, Move down, Make next and Remove buttons, an Add routine list (up
  to 20), Clear rotation (confirms), Cancel and Save. Saving an emptied list
  deletes the rotation, so it confirms like Clear, on the web and the phone.
  Row buttons name the position ("Move 2. Push A up") and keep keyboard focus
  on the row after a move. Save sends the whole list
  with its base and is held offline; a failed save keeps the edits, a save over a
  rotation that changed elsewhere shows the current one. Cancel, Escape and a
  click outside close a clean editor at once and ask before discarding edits.
  The editor follows the live rotation until the first edit.
  Evidence: [web record](../records/2026-12-30-app-2210/README.md).
- **Watch** (APP-2210): with a rotation, Today's start row offers the rotation's
  next routine ("Next up 2 of 3 · 4 exercises") and starts it; without one it
  keeps the routine not done longest. The watch does not edit or skip.
- **MCP** (APP-2210): `get_rotation` returns the order with names, which one is
  next, and its suggested top set, or null without a rotation. Agents do not
  edit it.
- Finishing a session of the next routine moves the rotation on, on any client.
  Another routine, no routine, or cancelling does not. Deleting a routine removes
  it from the rotation and keeps the next routine where it can.

### Start activity

- One sheet: compact title, close on the left, Start on the right. Defaults to an
  empty Strength Session. Selecting a routine only selects; Start creates.
- The optional name appears only for an empty session and survives selection and
  sport changes; a routine keeps its own name. The return key uses the same
  guarded start handler.
- Running, cycling, and WOD use Continue (Verder) and push within the sheet; Back
  restores selection, name, and scroll. Destinations keep their own unsaved-change
  protection.
- Close and swipe confirm only when a typed name would be lost. Starting disables
  edits, duplicate submission, and dismissal; failure keeps input for retry.

### Strength Session

- Starting a Routine creates Planned Sets and zero performed Sets. Only explicit
  logging records performance; plans and drafts never count toward totals or
  references ([ADR 0012](../adr/0012-separate-planned-sets-from-performance.md)).
  Exercise membership and order persist without logged Sets.
- The session follows the round-2 canvas
  ([companion](../../designs/app/session_redesign_final.md)): done exercises
  collapse, the current one shows its sets, upcoming ones wait below, and a Now
  card names the next set and logs it in one tap (rest counts down there). Each
  row logs by its check; tap opens the editor; swipe and long press offer the
  same set actions. An empty session starts from quick-start tiles; an ad hoc
  exercise offers steppers and last time's set.
- Set counts and the progress strip count working sets. Planned sets are working
  sets: a logged warm-up never uses one up when the plan is rebuilt.
- A set logged elsewhere (MCP or another device) fills the first open row with
  its planned rep target, alone or in a group. With no matching row it is added.
  Once the exercise has stored targets, free repeats leave planned rows open.
  Without stored targets, working sets advance the plan as before. It never fills a set that
  holds changes made here, a failed log, or a log still being sent, and a warm-up
  and a working set never fill each other.
- A session finished elsewhere says it ended, even when the device's plan is
  already gone; its title (in the page at large text) keeps the name, the
  duration and the working sets logged.
- Keep set edit/delete, repeat (prepares a draft), set types, previous performance,
  equipment increments, plates, rest timer, elapsed time, resume, and hosted score
  routes (hidden while Hosted Workouts are parked). Clearing a saved RPE leaves
  other fields unchanged.
- **Default rest** is per session and set from session options; a new session
  starts from the account's last choice on this device. A running rest timer
  belongs to the session it began in: another session, including a new one, never
  shows it, and it is cleared when the session ends anywhere. It survives an app
  restart in its own session.
- **Set groups** repeat generically. Rounds rest between rounds; AMRAP runs a clock
  and scores rounds plus sets, with no rest. Group classes are out of scope.
- Finish confirms leaving unfinished targets or drafts and counts only logged Sets;
  with none, it offers to delete the session. Then a recap shows what was done: the
  session saves at "Klaar", "Terug naar sessie" reopens it, and closing the app there
  keeps it open behind the resume bar. Work volume excludes warm-ups. Cancel keeps
  logged Sets but is not a completed Activity: exercise trends and volume, on web
  and phone, count completed sessions only (APP-2072). Both clear drafts and wait for pending
  set writes.
- Legacy history stays as recorded; never present prefilled targets as measured.
- **Next-load suggestion** (APP-1223): from the exercise's last two other
  sessions with a verified working set, `@foundry/core` `suggestNextLoad` suggests
  the next load. Only verified working sets count. Legacy routine targets,
  warm-ups, drop sets and failure sets are skipped. When every working set
  reaches its planned reps (or the first working set's reps without a plan)
  and none exceeds RPE 8, add the exercise's increment (+5 lb in pounds).
  A miss holds the load without rounding. Two consecutive sessions with a
  miss at the same load reset it 10% lower, snapped to the increment.
  Zero reps is always a miss. Keep planned reps after a miss or beating the
  plan. Without a plan a hit repeats the reps reached. Holds add 5 s and
  each unloaded bodyweight set adds a rep, even alongside weighted sets.
  Suggestions only fill open, untouched Planned Sets planned by load.
  Choosing a percentage here or through MCP protects the set even when
  it matches the inferred percentage. `plannedSets[].percentOfOneRepMax`
  stores a percentage or null for a load. A plan without the field predates
  it and can be either, so it gets no suggestion. Nor does a grouped Set that
  took over an earlier round's load, or a target that could not be logged (over
  the limits, or no load on a loaded exercise). It never changes a logged Set or
  a draft.
  Every non-warm-up Set logged from a plan stores the reps it was planned at
  (`sets.plannedReps`), so the next suggestion judges it against those, also
  when a drop or failure set took a planned slot. Sessions logged before the
  field fall back to the Planned Set at the same position among non-warm-up
  sets. Holds, and bodyweight without added load, grow
  from the count reached after a hit. The Now card
  offers it for all those sets of the exercise, each row, grouped or not, offers
  it for itself, and the set editor's plan line shows it ("On plan ·
  62.5 × 8 (+2.5)"). One tap [updates the plan without logging a Set](../records/2026-12-15-app-1706/README.md).
  An active Strength Session follows its Routine's current suggestion setting.
  If another device turns suggestions off, the phone hides outstanding offers
  when it receives the update. The session stays open and previously accepted
  targets stay in the plan. Train now and sessions whose Routine was deleted
  keep suggestions enabled. See the [Routine switch](../../designs/app/next-load-suggestions_final.md#reading-the-switch)
  for storage and query details.

### Past session and Repeat

- A past session uses its start-of-session strength references for records.
  Compare against the last matching session among the 50 earlier completed
  sessions (same Routine, otherwise same non-empty name without a Routine).
  An exercise missing there has no change row. Edit in the options menu
  changes the name. Delete still asks for confirmation.
- Share on a completed session previews a local PNG with only a localized
  heading, elapsed whole minutes and the verified non-warm-up Set count.
  Hide it without an end time or verified work. Export only that preview
  on explicit download (web) or system share (phone). Never capture the
  screen, persist a server copy or change the session on dismissal.
- Repeat creates a fresh Strength Session in the saved exercise order, including
  exercises without work. Skip deleted exercises and refuse to start if no
  exercise remains. Repeat and rename need a connection, but a known active
  session can still be resumed offline. Each verified non-warm-up Set becomes one Planned
  Set, in set-number order. Apply the current next-load suggestion to working
  positions when available and valid, otherwise keep the original load and
  count. Holds use seconds. Drop and failure sets retain their targets.
  No logged Sets, notes, RPE, timers, scores or device-local group layout
  transfer. The same 50-exercise and 500-target bounds as Routines apply.
- If a session is active, offer to resume it. Declining leaves it unchanged.
  The server checks for an active session atomically with creation.

### Train now

- The phone's exercise page offers **Train now** under its header (not in the
  session's exercise sheet), and the exercise library's row menu offers the
  same action (APP-871). Mobile only, like the Krachtprofiel outside a session
  ([ADR 0017](../adr/0017-mobile-leads-web-shares.md)).
- With no active session it starts a Strength Session for that exercise in one
  write (`workoutSessions.create` with `exerciseId`): named after the exercise,
  its references snapshotted, and last time's working Sets of the exercise
  (every set but warm-ups, in set order) as its Planned Sets. Last time is the
  session its "Last time" compares with (the latest completed one with the same
  name and no Routine among the 50 latest sessions), so plan and "Last time"
  agree; without one, or when it holds no working Set of the exercise, the
  session of the latest working Set among the exercise's 100 latest Sets
  (APP-884). Sets with the same number go by time on both sides. Without history it starts as an ad hoc exercise. A pound plan
  shows and logs in pounds, as planned. A long session name shrinks a little
  in the header before it truncates. It then opens the session, so the
  session, set editor, percentages, Krachtprofiel and recap are the ones above.
- With a session active it offers to add the exercise there, planned from the
  latest session that logged a working Set of it (`addExercise` with
  `planFromLastTime`), and opens it; an exercise already in that session opens
  it without asking and keeps its plan. The library row shows a spinner while
  Train now writes. Cancel writes
  nothing. Offline it still opens an active session that holds the exercise;
  adding or starting refuses, as does an unresolved active session.

### Connected-app setup

An agent can prepare a training through the [MCP](../runbooks/mcp.md) so the
person only confirms numbers, or log one afterwards. It uses the same records as
the app; there is no separate data.

- **Personal Exercises:** `create_exercise` reuses the in-app create path and
  returns the caller's existing Personal Exercise with the same name (ignoring
  case) instead of a duplicate. It takes the measure, reps unless given.
- **Routines:** `create_routine` uses the in-app create path, with its set, rep,
  and load limits and exercise ownership checks. Like the editors, it requires a
  name and at least one exercise and takes each exercise once. A retry with the
  same key and input returns the first result, even after the Routine was edited
  or deleted in the app, and never makes a second one.
- **Planned Sets:** `add_exercise_to_session` with `plannedSets` replaces that
  exercise's Planned Sets in an active session. A target is a load or a
  percentage of the session's 1RM (Measured unless a newer Manual), rounded to
  the exercise's step (5 lb in pounds). When the session has no 1RM for the
  exercise and nothing is logged for it, its references are snapshotted again
  first, so a 1RM saved after the exercise was added counts. No 1RM refuses the
  percentage. Both apps show
  the targets as they show a Routine's. A phone that already shows the exercise
  takes new targets in while nothing is logged for it and none of its rows has
  input from that phone; otherwise it keeps its own plan.
- **Logged afterwards:** a session's start (`date` and `startTime`), each Set's
  `loggedAt`, and the finish time can be given. Activities, history, volume,
  and references then see the given times. Times more than five minutes in the
  future, and Set or finish times more than five minutes before the session's
  start, are refused; the five minutes absorb clock skew between devices. A
  past start that matches a session already logged (active or finished, not
  cancelled) returns that session, so a retry never makes a second one. The
  MCP asks for Set and finish times once a session started over six hours ago,
  and refuses a past start while another session is active.
- **Repeated plans:** planning an exercise again replaces its targets.
  Percentages resolve against the session's 1RM, the one its percentage chips
  use, so repeating the same plan gives the same loads even after a newer 1RM
  is saved.

### Set editor

- A focused sheet with weight and reps value cards, four set-type segments, and
  last time's matching set (same type and position, with RPE and date) as its
  subtitle. Without advanced details it shows last time's sets, never an empty
  middle. Advanced adds percentage chips and optional RPE showing reps remaining
  (half values reachable), and the set's note. The 1RM source (measured, manual, estimated) is named
  wherever it is used. The sheet shows one estimated 1RM, labelled with where it
  comes from: this set, or history when the set gives none. How a percentage
  relates to the 1RM is explained behind an info button under the chips, not
  always on screen. Chip rows that scroll fade at their trailing edge while more
  chips are off screen. Simple or advanced is a choice in the editor menu,
  remembered on the device; advanced only shows more and offers no other way to
  log. Simple shows the note field only when the set has a note.
- **Note:** a logged Set can hold one note (`sets.notes`), stored trimmed, at most
  500 characters; an empty note is removed. A correction that leaves the note out
  keeps it, so an older app never wipes one, and an empty string clears it. The
  session's set rows, the phone's exercise history, and the session summary show
  it under the set (two lines at most), and the web and the MCP return it. The JSON
  export carries it and the sets CSV has a `notes` column. New, repeated, and
  swapped-in sets start without one; swapping back restores the original's.
- **Spoken set:** each set row in the phone's exercise history and the session
  summary is one accessible element with one spoken label: set number, load and
  reps in words ("20 kilograms, 5 reps"), set type or, for a working set, its
  RPE ("RPE 8"), estimated 1RM, then the note, each only when the row has it.
  A session set row speaks its RPE when it shows it. Every spoken phrase, the
  RPE included, comes from the en/nl message catalog.
  Placeholders such as "—" are never read.
  The session summary's visible chip and its "Best" line name the set's unit
  (`80 kg × 8`, `135 lbs × 5`); a bodyweight set shows none.
  "Best" is the heaviest set, compared in kg and shown in its own unit; total
  volume is in kg.
- Percentage chips use the session's 1RM: Measured unless a newer manual 1RM is
  saved. Choosing one changes the weight; the sheet shows the 1RM this set would
  produce. Missing references are unknown and do not block logging. Never replace
  entered reps or RPE with predictions.
- Krachtprofiel is a destination in the same presentation sharing the draft:
  references and sources, percentages (custom too), rep-max tables, and a
  weight-plus-reps estimate. Selecting a result stages it; Apply copies weight and
  reps; Back keeps the original draft. Browsing never changes saved references.
- In a session it opens from the set editor menu, the exercise menu, and a direct
  Krachtprofiel action on the current exercise card, beside Add set (hidden for
  bodyweight exercises).

### Holds

- A Personal Exercise is measured in reps or seconds, chosen when it is created
  and changeable when it is edited (phone and web). Quick create inside a session
  offers it with weight, on bodyweight, or in seconds (a bodyweight hold). Absent means reps, so
  every earlier exercise keeps counting reps; an edit that leaves the measure out
  keeps it, so an older app never clears one. Shipped holds are fixed by id.
- A hold reads and logs seconds everywhere, stepped in fives from 30. Its load is
  optional added weight on any equipment, and its Sets never feed One-rep Max
  references, rep maxes, percentages, or work volume.
- Sets carry no measure of their own: switching an exercise re-reads the Sets
  already logged, which the phone's form says, and drops or restores their
  set-derived references. Manual 1RMs and the logged numbers stay.

### Krachtprofiel outside a session

- The exercise page shows a Krachtprofiel row under the 1RM card for loaded
  exercises; bodyweight and timed exercises have none. It opens the profile with
  no active session (`/strength-profile`), read-only: the account's current
  references and their dates, percentages (custom too) and rep-max tables from
  the same 1RM a new session would use. Nothing is selectable and there is no
  Apply or Enter 1RM.
- Mobile only. The web has no Krachtprofiel; the feature is mobile-exclusive in
  `packages/core/src/features.ts`
  ([ADR 0017](../adr/0017-mobile-leads-web-shares.md)).

### Set Drafts

- The session plan and each set's draft live on the device per account and session.
  They survive dismissal, restart, and sign-out while the session is active. Logging,
  discard, or session end clears a draft. Another account never sees them, and they
  do not sync between devices. A draft carries the note like reps and weight, and a
  note typed here counts as a change made here; a draft whose note was not touched
  never overwrites the stored one. Drafts from builds before account scoping are not
  carried over.
- Recording a Set needs a connection. Offline, the set is marked failed without being
  sent, rest still runs, and finishing is blocked until it is retried or removed. A
  stable operation identity prevents a duplicate after a lost acknowledgement; input
  stays after failure.

### Strength references

Logged Sets are authoritative ([ADR 0013](../adr/0013-sourced-strength-references-and-session-snapshots.md)).
Per account and exercise, store current references with source Set, date, value,
unit, and formula:

- **Measured:** heaviest eligible logged single.
- **Estimated:** highest Epley estimate from eligible multi-rep Sets; no unstated
  RPE correction; high-rep results labelled approximate.
- **Eligible:** explicitly logged positive load with ≥ 1 rep, any set type, in
  active, completed, or cancelled sessions. Excludes plans, drafts, zero-rep
  attempts, and unverified legacy sources. Units normalized.
- **Manual 1RM:** kept separate, labelled, selectable, never overwritten or shown
  as measured. Saved at finish or cancel with logged Sets, and used in place of
  Measured only when newer.
- **Warm-ups** are excluded from 1RM on the client: row, toast, recap, and work
  volume. Server references still count warm-up singles until eligibility changes.

Each session snapshots resolved references with provenance; later source changes
affect only later sessions. Percentages use the entered weight after equipment
rounding. Bodyweight exercises log added load (`+kg`, zero allowed); their
references, percentages, and predictions stay unavailable until a load convention
exists. Percentage and inverse calculations live beside `calculateOneRepMax` in
`@foundry/core`.

### Apple Watch

The Foundry watch app (design `designs/watch/watch_final.md`, API
[watch-api](watch-api.md)) follows and logs the active Strength Session.

- **Start:** the watch starts a Routine or an empty session; starting needs a
  connection. With a session running, the watch opens on it.
- **Next set:** the first open Planned Set, or a chosen exercise's next set. The
  suggested load comes from the plan, then the last Set logged this session,
  then last time. The Digital Crown changes weight by the exercise's step
  (2.5 kg or 5 lb when unknown) and reps by one.
- **Offline queue (choice 5A):** a logged Set shows at once and waits in the
  watch's outbox until a call succeeds; waiting Sets show a dashed dot. Only
  `watch:failed` is sent again; a refused Set shows a banner and leaves the queue.
  The watch keeps a copy of the session, routines and home so it opens offline.
- **Rest:** logging a Set starts the session's default rest; "+30 s" extends it
  and "Klaar" ends it. A tap on the wrist at the end follows Profile › Apple Watch.
- **Finish on the watch (choice 6A):** the watch finishes the session after a
  confirmation showing Sets and volume; it needs a connection and flushes waiting
  Sets first. A session finished elsewhere shows as finished on the watch.
- **Pairing:** Profile › Apple Watch pairs, sets the watch's modules and rest
  tap, and unpairs. Signing out on the phone unpairs its watch. A revoked key
  wipes the watch's key, copy and outbox.

### Progress overview (APP-1222)

Progress opens on an overview ([design](../../designs/app/progress-overview_final.md)),
read from the one query `progress.overview`:

- Working sets per primary muscle group this week, against the average of the
  four complete weeks before. Warm-ups and sets outside completed sessions do
  not count; weeks start on the local Monday.
- Estimated 1RM sparklines for up to five loaded exercises with the most
  confirmed working sets in the last 12 weeks: per session the best Epley
  estimate over reference-eligible sets. Ties go to the more recent session.
- The three newest set-derived One-rep Max records, one per exercise.
- Counted weigh-ins of the last six weeks and the latest weigh-in ever. The
  change names the span the weigh-ins really cover ("in 3 days", "in 2
  weeks", "within a day" for one local day); the title says "6 weeks" only
  when they span it (APP-2068).
- On the phone, tiles to Body, Running and Cycling; the web shows Body only.

An account with no strength set, no weigh-in and no Run or Ride sees one empty
state with a start button. Otherwise a missing strength history shows one
"no strength training yet" card and the rest stays. "All exercises" opens a
searchable list: without a query the exercises with a current 1RM, with one
every match. A row opens the exercise detail on the phone and the exercise's
charts on the web (`/progress?exercise=`). The web keeps the search in the URL
as it is typed (replacing the history entry), so Back restores it.

An exercise's 1RM chart shows, next to its records in kilos, the same
per-session best Epley estimate as the overview's sparklines
(`sessionEstimates` in `@foundry/core`), so a session that improved
multi-rep sets shows without a new record. Only completed sessions count; on
the phone two sessions on one day each keep a point, labelled with the time
(APP-2068).

## States

Navigation stays available while routines load or fail. Distinguish no routines
from unavailable data; keep loaded rows during refresh or disconnection; offline
cold start assumes no cached list. New mutations need a connection and show
pending on the initiating action.

## Out of scope

EMOM flows and group classes; bodyweight load conventions; durable offline training
on the phone (the watch queues Sets, above);
routine search, duplication, or bulk selection.

## Acceptance

Web keeps working against the shared routine/session API. Design:
[session redesign](../../designs/app/session_redesign_final.md). Evidence:
[app redesign](../records/2026-10-07-app-redesign/README.md),
[exercise library](../records/2026-09-28-exercise-library/README.md).
Original spec: issue #94.
