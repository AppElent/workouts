---
type: record
kind: verification
description: Read for the APP-2249 Home checks with optional cards.
version: 1.0.0
date: 2026-12-26
---

# Home with a rotation and a weekly check-in

[APP-2249](https://linear.app/appelent/issue/APP-2249) on iPhone 14 simulator,
390 pt, iOS 27, light appearance, shared development backend.

| Both cards present | Default | Accessibility XXXL | Check-in alone at XXXL |
| --- | --- | --- | --- |
| Dutch | [Start](both-nl.png) | [Week](both-nl-xxxl.png) | [Week](check-nl-xxxl.png) |
| English | [Start](both-en.png) | [Week](both-en-xxxl.png) | [Week](check-en-xxxl.png) |

At XXXL the week comparison fits above the tabs before scrolling with either
card or both. The rotation alone gave the same first screen as both cards.
Scrolling shows [Start and Skip](next-nl.png), the [Dutch period](period-nl.png), the [English period](period-en.png) and [Apply](apply-button.png).
Default sizes keep the original order.

[Idle Home](rows-en.png) opened the [activity picker](start.png) from Start
and [History](history.png) from the week comparison. History shows the heavy
session, Fran and last week's run. [Resume](active-en.png) replaces Start
during a session. [Empty Home](empty-en.png) has one Start and no zero totals.
[First Run](first.png) was opened directly on the signed-in simulator. Its workout option opened [Train](train.png).

The rotation and ready proposal came from the card tests. Temporary local
inputs also supplied the session, empty state and recent and historical rows.
Week totals came from the development account. No fixture data was saved.
