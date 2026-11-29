---
name: log-a-past-training
description: Use when the user tells Foundry about a strength training they already did and wants it recorded.
metadata:
  version: "1.0.0"
---

# Log a past training

1. Find each Exercise with `list_exercises`; `create_exercise` only for a movement
   the catalog lacks.
2. `start_strength_session` with `startedAt`: when the training began, in ISO 8601.
   The session then counts on that day everywhere. Repeating the same `startedAt`
   returns the session it made, so a retry is safe. A past session is refused
   while another is active: ask the user to finish that one first.
3. `log_set` for each performed Set, with `loggedAt` for when it was done. Set
   numbers count per Exercise from 1. `loggedAt` is required once the session
   started more than 6 hours ago, and it dates 1RM and progress records.
4. `finish_strength_session` with `endedAt`, for example the last Set's time. It is
   required once the session started more than 6 hours ago.

Use the reps and loads the user gave. When you have to guess a value, such as
the start time, ask first instead.
