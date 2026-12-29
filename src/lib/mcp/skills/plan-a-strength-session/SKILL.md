---
name: plan-a-strength-session
description: Use when the user wants Foundry to set up a training they are about to do, or to save a reusable Routine.
metadata:
  version: "1.1.0"
---

# Plan a Strength Session

1. Find each Exercise with `list_exercises` (filter by name or muscle group). Only
   when the catalog has no fitting movement, `create_exercise`.
2. `start_strength_session`, free-form or with a `routineId` from `list_routines`.
   When the user asks what to train today, `get_rotation` names the next Routine
   in their Rotation (null when they have none).
   Only one session can be active; when one already is, it comes back with
   `alreadyActive: true`, so continue that one.
3. `add_exercise_to_session` once per Exercise, with `plannedSets`: target reps and
   a load, either `weight` in the user's unit or `percentOfOneRepMax`.
   - A percentage needs a stored 1RM. Check `list_one_rep_maxes`; when there is
     none, ask the user and save it with `record_one_rep_max`, or give a weight.
4. The user confirms each Set in the app while training. Do not log the Sets
   yourself and do not finish the session.

## Save a reusable plan

To save the plan for later, `create_routine` with the Exercise IDs in order, each
with suggested sets, reps, and an optional load. Check `list_routines` first so
you do not add a near-duplicate.
