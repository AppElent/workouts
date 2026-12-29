# Routine rotation and Next up

Issue: [APP-1224](https://linear.app/appelent/issue/APP-1224). Status: settled by the owner under the factory runbook's Decisions (no choice was both good and hard to reverse). Screens: [rotation_final.html](rotation_final.html), PNGs in [rotation_final/](rotation_final/).

## Choices

| Question | Chosen | Why |
| --- | --- | --- |
| Where the rotation lives | One row per account in a new `trainingRotations` table ([ADR 0020](../../docs/adr/0020-routine-rotation-row.md)) | Foundry has no profile table, and a field on `routines` would need an order across rows. |
| Repeats | Allowed (A, B, A) | Common split patterns repeat a day; the advance works by position, so repeats cost nothing. |
| Next up while a session is active | Hidden | The active session is what the person is doing; Next up returns when it ends. |
| Suggested top set | The routine's first exercise: the heaviest set of its next-load suggestion, or else its planned load and reps | The first exercise is the main lift; the session offers the same suggestion. |
| Platforms | Phone (iOS and Android) first. APP-2210 added the web (Next up and the editor as a dialog on Train), the watch's start row and MCP's `get_rotation`. Finishing anywhere advances | [ADR 0017](../../docs/adr/0017-mobile-leads-web-shares.md): new training features land on mobile; the advance is in the shared `finishSession`. |
| First Run step | Not added | First Run shows only to an empty account, which has no routines to rotate. |

## Screens

1. **Home:** Next up is the second card, between Start activity and This week, only with a rotation and no active session. Overline "Next up · 2 of 3", the routine name, "Suggested top set", the set, a Start pill and a Skip text action.
2. **Train:** the same card under Start activity. A Rotation row under the routines opens the editor ("3 routines ›").
3. **Train without a rotation:** no card; the Rotation row reads "Train your routines in order" with "Set up ›". No routines: no row.
4. **Rotation editor** (modal stack screen, Cancel in the toolbar, Save as the form's bottom action like the other editors): numbered rows in order, the next one marked "Next up", a help line, then an "Add routine" list of the person's routines (tap appends, up to 20; at 20 the rows stop being buttons and the list's footer says a rotation holds up to 20 routines), and "Clear rotation" (confirms) when a rotation exists. Each row's menu: Move up, Move down, Make next, Remove; its swipe: Remove only (the lists standard reveals at most two swipe actions, and the menu is the visible route for the rest). Save is disabled until something changed or while saving; a failed save keeps the edits. Cancel, swipe and Back close a clean editor at once; with edits they ask "Discard changes?" (Discard changes / Keep editing), per the editors standard.

## Behaviour

- **Advance:** finishing a Strength Session whose `routineId` is the routine at `nextIndex` moves `nextIndex` one on, wrapping to 0. It happens in `finishSession`, so the phone, web, watch and MCP all advance. A session that was already finished does not advance again (finish returns early). Another routine, no routine, or cancelling does not advance.
- **Skip:** moves one on and wraps. The client sends the index it showed, so a double tap or a stale screen skips once.
- **Delete a routine:** every occurrence leaves the rotation; the next index points at the same next routine, or at the one after a removed next routine, wrapping. An emptied rotation is deleted.
- **Save:** 1 to 20 entries of the person's own routines; `nextIndex` within range. Saving an empty list clears.
- **Without a rotation:** no row exists; Home, Train and every finish flow behave as before.
- **Account:** account deletion removes the row and the JSON export includes it (`convex/lib/personalData.ts`). Clear test data removes it with the routines.

## Copy

| Key | English | Dutch |
| --- | --- | --- |
| Overline | Next up · {position} of {total} | Volgende · {position} van {total} |
| Top set label | Suggested top set | Voorstel zwaarste set |
| Start / Skip | Start / Skip (VoiceOver: "Start next up: {name}") | Start / Overslaan ("Volgende starten: {name}") |
| Rotation row | Rotation; {count} routines ›; Train your routines in order; Set up › | Rotatie; {count} routines ›; Train je routines op volgorde; Instellen › |
| Editor | Rotation; Order; Add routine; Next up; Move up; Move down; Make next; Remove; Clear rotation | Rotatie; Volgorde; Routine toevoegen; Volgende; Omhoog; Omlaag; Als volgende; Verwijderen; Rotatie wissen |
| Help | Finishing a session of the next routine moves the rotation on. Other routines do not count. | Na een afgeronde sessie van de volgende routine schuift de rotatie door. Een andere routine telt niet mee. |

## Data model

```ts
trainingRotations: defineTable({
  userId: v.string(),
  routineIds: v.array(v.id("routines")), // 1..20, repeats allowed
  nextIndex: v.number(),                 // 0 <= nextIndex < routineIds.length
}).index("by_user", ["userId"]),
```

No migration: existing accounts have no row. Rollback: remove the UI and the
functions; the table can stay empty or be dropped once its rows are deleted.
