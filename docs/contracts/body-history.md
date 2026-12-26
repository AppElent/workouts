---
type: contract
description: Read when changing body measurements, historical readings, or their backfill.
version: 1.0.0
status: current
---

# Body history and Progress reads

Body metrics remain authoritative. Add one disposable bodyWeights row per
weigh-in, keyed by metric ID, with owner, date, original creation time, source,
weight and unit. This keeps notes out of the trend and supports direct seeks
for the newest weight and the newest manual weight on its local day. A field
on the original row would still read notes and could overflow a full document.
A separate bodyFatReadings row stores the metric ID, owner, date, original
creation time and percentage for each body-fat measurement. This allows a
single lookup even after years of weight-only entries. The deployment
backfills both indexes in small batches. Writes and deletes update them
atomically. Account and test resets delete both, and export includes
only originals. Keep both tables and write paths if rolling readers back.

APP-2248 keeps all readers on originals throughout preparation. Before
APP-2049 switches readers, verify migrations:backfillBodyReadings succeeded
on shared dev, staging and production. Keep writers active on rollback.
If interrupted, resume the migration before switching readers.

New notes allow 16,384 UTF-16 code units, enough for long journal entries.
Larger submissions receive the existing invalid-field error. Saved notes
of any length and successful operation retries remain intact. No exception
to the Convex free-text standard is needed.
