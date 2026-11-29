---
name: review-progress
description: Use when the user asks how their training or nutrition is going, for a week, an Exercise, or their 1RMs.
metadata:
  version: "1.0.0"
---

# Review progress

- A week: `show_week_overview` (Monday to Sunday, defaults to this week). Without
  views, `list_activities` and `get_nutrition_week` give the same data.
- One Exercise: `show_exercise_progress` for estimated 1RM or top set per session,
  weekly volume, and recorded 1RMs. Without views, `get_exercise_history` and
  `get_exercise_volume`.
- 1RMs: `list_one_rep_maxes`, with each value's source.
- Nutrition against goals: `get_nutrition_day`, `get_nutrition_week`, and
  `get_nutrition_goals`.
- Everything at once: `open_foundry`.

An open view may offer its own tools that change what it shows (for example
`go_to_week` or `set_range`); use them for the open view instead of opening a new
one. Pass `timeZone` so days match the user's calendar.
