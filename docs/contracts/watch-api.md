---
type: contract
description: Read when changing what a paired Apple Watch may call, its key, pairing, or the /watch/v1 routes.
version: 1.4.0
status: current
---

# Watch API

A paired Apple Watch calls `/watch/v1/*` on the Convex deployment's
`.convex.site` origin by itself, with a key the phone gave it. The key stands
for one person (APP-1179). Design: [watch_final.md](../../designs/watch/watch_final.md),
precedent: Gather's watch API.

## Pairing (Convex functions the iPhone app calls)

| Function | Args | Returns |
| --- | --- | --- |
| `api.watch.pair` (mutation) | `{ installId, sessionId }` | `{ deviceId, key, siteUrl }` |
| `api.watch.devices` (query) | `{}` | `[{ deviceId, installId, createdAt, lastSeenAt: number \| null }]`, newest first; `[]` signed out |
| `api.watch.revoke` (mutation) | `{ deviceId }` | `null` |
| `api.watch.forgetSession` (mutation) | `{ sessionId }` | `null` |

- `installId`: one id per phone (`[A-Za-z0-9-]{8,64}`), so a new watch on the
  same phone replaces the old one's key. `sessionId`: the phone's Clerk session
  id (`sess_…`); the key ends with that session.
- **The key** is `fw_` and 64 lower-case hex digits (256 random bits),
  returned once. `watchDevices` keeps only its SHA-256. Pairing the same
  `installId` again replaces the row. At most ten watches a person: the least
  recently seen goes first. 20 pairings an hour a person; more throws
  `ConvexError({ code: "limit" })`.
- **Only the signed-in Foundry app pairs.** Connected apps and MCP are refused
  by every function above (`rejectConnectedApps`).
- `siteUrl` is the deployment's `CONVEX_SITE_URL` (`https://…convex.site`).
- **Handoff** (unchanged from the spike, APP-1178): WatchConnectivity
  application context `{ deviceKey, siteUrl, units, defaultRestSeconds, locale }`,
  or `{ unpaired: true }`. `deviceKey` is `pair`'s `key`.
- **Nudge:** after a write on the phone that the watch may show, the phone
  sends the same context again with a new `sentAt` (seconds since 1970): a few
  seconds after the last write, or when the app leaves the foreground
  (`nudgeWatch`). The watch reads a newer `sentAt` as "something changed" and
  fetches `home` again (APP-1183).
- **Complications** never call this API and never see the key. They draw the
  last `home` answer, which the watch app keeps in the app group and wipes with
  the key. The watch app reloads them after every answer.
- **Hourly:** the watch app asks watchOS for a background fetch 20 minutes
  ahead (`Glance.fetchEvery`). watchOS keeps one request, and a new one cancels
  it, so a wake from the phone or closing the app asks only when nothing is
  pending. A fetch that succeeded, or the background fetch itself, asks for the
  next one. watchOS drops a request that comes due while the app is open, so
  closing the app asks again when the date has passed. After a wake, a request
  20 minutes overdue counts as lost and is asked again (`Glance.nextFetch`).
  watchOS wakes only an app with a complication on the active face, and may
  delay or skip a wake, so an hour is the aim and not a guarantee. Opening the
  watch app always fetches.
- **What ends a key:** `watch.revoke`; `watch.forgetSession` on sign-out;
  Clerk's `session.ended`, `session.removed` and `session.revoked` webhook
  events for the session that paired it; account deletion (in the app, via
  the account portal, or Clerk's `user.deleted`); Clear test data. Revoking
  deletes the row: there is no `revokedAt`. The export leaves `watchDevices` out.

## Routes

Send `Authorization: Bearer <key>`. Answers are JSON, `cache-control: no-store`,
and carry `version: 1`. Every call resolves the key and the person again in
the transaction that reads or writes. `lastSeenAt` moves at most hourly.

Optional query parameters on every GET: `date` (`YYYY-MM-DD`, the watch's
local day; default the day at `utcOffsetMinutes`) and `utcOffsetMinutes` (minutes east of UTC,
−840…840; default 0). They place "today" and "this week" (Monday to `date`).

### `GET /watch/v1/home`

```json
{
  "version": 1,
  "session": { "id": "…", "name": "Push A", "startedAt": 1765100000000, "setsLogged": 6 } | null,
  "nutrition": {
    "date": "2026-12-07",
    "energy": { "goal": 2300, "direction": "max", "eaten": 460, "left": 1840, "approximate": false, "incomplete": false } | null,
    "protein": { "goal": 160, "direction": "min", "eaten": 48, "left": 112, "approximate": false, "incomplete": false } | null
  },
  "week": { "from": "2026-12-07", "sessions": 2, "volumeKg": 18240, "runs": 1, "runMeters": 8200, "rides": 0, "rideMeters": 0 },
  "nextRoutine": { "id": "…", "name": "Push A", "exerciseCount": 4, "lastDoneAt": 1764900000000 | null, "doneToday": false, "rotation": { "position": 2, "total": 3 } } | null,
  "doneRoutine": { "id": "…", "name": "Benen", "minutes": 52 | null } | null
}
```

`energy` is kcal, `protein` grams; `null` without that goal. With both a
minimum and a maximum, `goal` is the maximum, as in the phone's diary.
`direction` is `min` only without a maximum. `left` may be
negative (over goal). `approximate`: estimates are in the total (the phone's
`~`); `incomplete`: a logged food lacks the figure (the phone's `≥`). `nextRoutine` is the Rotation's next routine, with
`rotation` (its position from one, and the Rotation's length; APP-2210), or
without a Rotation the routine not done longest (never done first) and no
`rotation`; `null` without routines. Older watches ignore `rotation`. `doneRoutine` is the routine of the last
session finished on `date`, with its length; the watch shows it instead of the
start row. `null` when none was.

### `GET /watch/v1/session`

```json
{
  "version": 1,
  "session": {
    "id": "…", "name": "Push A", "startedAt": 1765100000000, "routineId": "…" | null,
    "exercises": [{
      "exerciseId": "…", "name": "Bankdrukken", "unit": "kg", "step": 2.5,
      "bodyweight": false, "measure": "reps",
      "planned": [{ "weight": 80, "reps": 8 }],
      "logged": [{ "setId": "…", "setNumber": 1, "weight": 80, "reps": 8, "setType": "working", "loggedAt": 1765100100000 }],
      "lastTime": [{ "weight": 80, "reps": 8 }]
    }]
  } | null
}
```

- `name` is `null` for a session started empty. `session` is the person's
  active Strength Session, or `null`: finished and
  cancelled sessions are not shown; the watch keeps its own copy to say
  "is afgerond".
- Exercises in session order; an exercise with logged Sets but not in the
  plan follows. `unit` is the unit of the exercise's plan, else its most
  recently logged Set, else its `lastTime`, else `kg`; `planned`, `logged`, `lastTime` and `step` are in
  that unit. `step` is the weight increment: `getWeightStep` in kg, always 5 in lbs (as the phone).
  `bodyweight` is true for bodyweight equipment: `weight` is then the extra load.
  `measure` is what `reps` holds (`reps`, `seconds`, `meters`, …).
- `lastTime`: the working Sets of the last other session with this exercise.

### `GET /watch/v1/routines`

```json
{
  "version": 1,
  "routines": [{ "id": "…", "name": "Push A", "exerciseCount": 4, "lastDoneAt": 1764900000000 | null }],
  "recentExercises": [{ "id": "…", "name": "Bankdrukken" }]
}
```

Routines in the phone's order (newest first). `recentExercises`: up to 12
exercises logged most recently, for "+ Oefening".

### `POST /watch/v1/changes`

`{ "changes": [...] }`, 1 to 50, at most 64 KB. Answer
`{ "version": 1, "results": [...] }` in the same order. Each change carries
the watch's own `key` (8 to 64 characters, a fresh UUID per change):

| `kind` | Fields | `ok` result |
| --- | --- | --- |
| `session.start` | `routineId?` (absent: empty session) | `{ key, ok: true, sessionId }` |
| `set.log` | `sessionId`, `exerciseId`, `weight`, `reps`, `unit` (`kg`\|`lbs`), `setNumber?` (default: next for that exercise), `setType?` (default `working`), `plannedReps?`, `rpe?`, `loggedAt?` (ms, when done offline) | `{ key, ok: true, setId }` |
| `exercise.add` | `sessionId`, `exerciseId` | `{ key, ok: true, exerciseId }` |
| `session.finish` | `sessionId`, `endTime?` (ms) | `{ key, ok: true, sessionId }` |

- **Each change is its own transaction**, so a refused one never holds up
  the rest.
- `plannedReps` is the positive rep target of the selected planned set. Keep it unchanged when editing actual reps or queuing a change offline. Omit it for warm-ups, free sets and previous-performance prefills. The session returns it on logged sets when present. A drop or failure uses a slot only with a target. Older payloads remain valid.
- **A key counts once** per person: `set.log` through `strengthLogReceipts`,
  `session.start`, `exercise.add` and `session.finish` through `operationReceipts` (kind
  `watchChange`). The same key again answers what the first did and changes
  nothing; the same key for another kind of change, or with other fields (any but `setNumber` on a `set.log` that left it out) is `watch:conflict`.
- Finishing a session that is already finished answers `ok`.
- A refused result is `{ key, ok: false, kind: "watch:…", message, field? }`:

| `kind` | Meaning | Resend? |
| --- | --- | --- |
| `watch:failed` | Unexpected server error | Yes, same key |
| `watch:bad-request` | Malformed change | No |
| `watch:not-found` | Session, routine or exercise does not exist (or is not yours) | No |
| `watch:session-ended` | The session was finished or cancelled elsewhere | No |
| `watch:active-session-exists` | `session.start` while another session runs | No |
| `watch:empty-session` | `session.finish` with nothing logged | No |
| `watch:conflict` | Key reused with other fields | No |
| `watch:invalid` | A value out of range; `field` names it | No |

## Refusals of a whole request

Body `{ kind, message }`.

| Status | `kind` |
| --- | --- |
| 401 | `watch:not-signed-in`: no key, malformed, unknown or revoked (with `www-authenticate: Bearer`) |
| 403 | Not sent today; the watch treats it as 401 |
| 429 | `watch:rate-limited`, with `Retry-After` in seconds |
| 400, 413 | `watch:bad-request` |

A 401 or 403 wipes key, copy and outbox on the watch. Limits per watch: 60
requests a minute (burst 120) and 120 changes a minute (burst 300); pairing 20
an hour per person (`convex/lib/watchRateLimits.ts`). A caller without a valid
key costs one indexed read and is not counted.

## Acceptance

- The raw key is in no table, log or later answer.
- A revoked key refuses the very next call, reads and writes alike.
- The same `set.log` sent twice leaves one Set.
- `convex/watch.test.ts` covers all of this.
