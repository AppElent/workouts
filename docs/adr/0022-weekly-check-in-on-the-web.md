---
type: decision
description: Read before adding a nutrition screen to the web, or changing where the Weekly Check-in shows or how a second Apply is handled.
version: 1.0.0
status: accepted
date: 2026-12-29
---

# Show the Weekly Check-in on the web dashboard too

ADR 0017 keeps nutrition on the phone, and ADR 0021 therefore made the
Weekly Check-in mobile only. People review their week at a computer after
logging on the phone, so APP-2238 asks for the same review on the web.

The web dashboard shows the Weekly Check-in: the same week, data gaps,
proposal, goal per week and decisions as the phone, from the same
`energyBalance` functions. Logging, the Diary and Nutrition Goals stay on
the phone. A check-in counts as applied for its Monday, and for every
earlier Monday once a later one is applied, so a second Apply from another
surface or time zone reports the saved goal instead of writing again.

## Consequences

- The web gets one nutrition card, not a nutrition area; a new web nutrition
  screen needs its own decision.
- Copy and states are kept in step on both surfaces by hand; the contract
  ([Nutrition diary](../contracts/nutrition-diary.md)) is the reference.
- Around midnight, a device in a later time zone can apply next week first;
  an earlier-zone device then sees its week as applied.

## Rejected

- A web Nutrition area: logging is a phone job (ADR 0017), and one card
  covers the weekly review.
- Phone only: leaves the review where people do not do it.
