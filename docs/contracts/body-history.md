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
only originals. Keep the table and write paths if rolling readers back.
Until the migration component reports completion, summary queries use
the newest original measurements, capped at 5,000 rows or 2 MiB plus the
last document. This prevents backdated writes from replacing newer data
during rollout. Remove the fallback only once all deployments have finished.
After a rollback of writers, rebuild both projections before switching back.

Body pages use the existing date index and Convex cursors for tied times.
Limit pages by bytes and rows. Charts and strength suggestions use
the weight index directly. Installed builds retain a bounded array of up to
1,000 recent measurements plus the latest counted weight and body-fat reading
when missing from that page. Only the cursor endpoint is intended for walking the full history.
Existing notes stay intact. New notes need no extra limit for these reads
because the page budget allows for a full final document.

A oneRepMaxes by_user_date index would rank attempts, not personal bests.
Seek distinct exercise IDs, then the best value per source and unit, before
comparing converted values and ranking by date. This keeps a long history
for one exercise from crowding out other lifts.
