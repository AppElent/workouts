---
type: record
kind: verification
description: Read for the APP-2054 Home and History checks on iPhone 14.
version: 1.0.0
date: 2026-12-26
---

# Home and History at 390 points

[APP-2054](https://linear.app/appelent/issue/APP-2054) on base 725fabc7,
iPhone 14 simulator, iOS 27, light appearance, shared development test account.
Supports the [activity row contract](../../contracts/endurance.md).

| Home | Default | Accessibility XXXL | Recent rows at XXXL |
| --- | --- | --- | --- |
| English | [Start](2054-home-en.png) | [Week](2054-home-en-xxxl.png) | [Three volumes](2054-rows-en.png) |
| Dutch | [Start](2054-home-nl.png) | [Week](2054-home-nl-xxxl.png) | [Two volumes](2054-rows-nl.png) |

The week comparison fits above the tabs before scrolling in both languages
with no active session, rotation or check-in proposal. The weight field
retains a full row. Start opened the activity picker.

[History](2054-history-nl.png) shows a flame for the session containing a
Fran score and dumbbells for the neighbouring sessions. Its accessibility
label includes WOD. [Home](2054-wod.png) shows the same session using a
temporary local selection of rows five through eight. The shipped query
still requests the latest four. The Running filter showed a 5 km run at
6:00/km. No test-account data was changed.
