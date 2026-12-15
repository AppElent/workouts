---
type: record
kind: verification
description: Native iOS tap results for the next-load suggestion and adjacent checkbox on strength rows (APP-1706).
version: 1.0.0
date: 2026-12-15
---

# Next-load suggestion taps on iPhone SE

Foundry Dev on iOS 27, iPhone SE 3 (375 × 667 pt), Dutch. A local fixture
rendered SessionSetRow and SessionGroupItemRow with the APP-1706 change on
0b4ac08d. Each tap started with six unchecked 60 kg × 8 sets. The fixture
recorded callbacks and resulting plan values, then reset without saving.

All 48 taps matched the expected callback and plan. At both text sizes, the
centre, left, top and bottom edges, and positions 4 pt and 1 pt inside the
right edge accepted the suggestion. So did the right edge itself and 3 pt
beyond it. Only the addressed set changed to 62.5 kg × 8. All six stayed open.

| Row | Centre y at default / 179% | Visible right x | Last accept x | First log x |
| --- | --- | --- | --- | --- |
| Ordinary | 117 / 161 | 279 | 282 | 283 |
| Grouped | 196 / 247 | 295 | 298 | 299 |

At the shared boundary, 1 pt past it and at the checkbox centre, each tap
logged once at 60 kg. The body opened the editor once without logging.

[Default](app1706-ios.png) · [Large text](app1706-ios-large.png) · [Large text in dark mode](app1706-dark.png)
