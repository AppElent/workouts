# Progress overview: final design (APP-1222)

Progress opens on an overview of recent training instead of an empty exercise
picker. Built on the approved [cards, charts and the accent rule](cards-charts_final.md)
(APP-1219, 8 December 2026), whose Progress "after" screen this design
completes with the issue's contents.

- **Study:** [progress-overview_final.html](progress-overview_final.html): phone
  with data, empty account, weight and runs only, 320 pt at Dynamic Type XL,
  the exercise list, and the web overview; dark and light, NL and EN.
- **Settled:** by the owner under the factory's Decisions rule (one good
  direction, already set by D1, cheap to change), 23 December 2026.
- **Data model:** none. One read-only Convex query, `progress.overview`.

## Decisions

| # | Question | Chosen | Why |
| --- | --- | --- | --- |
| 1 | Sets per muscle group | Working sets (no warm-ups) per **primary** muscle group (`primaryMuscleGroup`), this week, against the average of the four complete weeks before. Neutral bars, the average as a dotted tick. | Counting every listed muscle doubles compound sets. Bars are plain data under the accent rule. |
| 2 | Top lifts | Up to 5 loaded exercises with the most confirmed working sets in the last 12 weeks; per session the best Epley estimate. Sparkline scaled to its own range, value and a neutral delta since the first point. | `oneRepMaxes` keeps only the current best, so the trend comes from sets. |
| 3 | Latest records | Newest set-derived One-rep Max per exercise (measured or estimated), 3 rows, with the set that made it. Only the newest row in accent with "Record". | At most one highlighted value per card. |
| 4 | Body weight | Counted weigh-ins of 6 weeks (manual over Health), latest value, neutral delta. No weigh-in: D1's "Nog geen meting · Weeg je ›". | D1 copy and chart. |
| 5 | Body, Running, Cycling | Link tiles under the cards on the phone; the web shows Body only. They open the existing views unchanged. | Issue scope. |
| 6 | Empty account | No strength set, no weigh-in and no Run or Ride: one empty state with "Activiteit starten". Otherwise strength cards that lack data say what's missing and the rest stays. | AC: no empty tiles; a runner still reaches Running. |
| 7 | Exercise list | "Alle oefeningen ›" opens a searchable list: without a query the trained exercises, with a query every exercise. A row opens the existing exercise detail (phone) or the existing per-exercise charts (web). | The picker becomes a searchable list. |
| 8 | Large text | At 1.35+ rows go to two lines and the link tiles become one list. | D1's XXXL rule. |

## Copy (NL / EN)

| Key | NL | EN |
| --- | --- | --- |
| Muscle card | Werksets per spiergroep · deze week · gem. 10 · Stippel: gemiddelde van de 4 weken ervoor | Working sets per muscle group · this week · avg 10 · Dots: average of the 4 weeks before |
| Lift card | Geschatte 1RM · 12 weken · Alle oefeningen › | Estimated 1RM · 12 weeks · All exercises › |
| Records | Recente records · Record | Recent records · Record |
| Weight | Gewicht · 6 weken · ▼ 1,3 kg in 6 weken | Weight · 6 weeks · ▼ 1.3 kg in 6 weeks |
| Links | Lichaam · Hardlopen · Fietsen | Body · Running · Cycling |
| Empty | Nog geen voortgang · Na je eerste training zie je hier je sets per spiergroep, je 1RM en je records. · Activiteit starten | No progress yet · After your first training you'll see your sets per muscle group, your 1RM and your records here. · Start activity |
| No strength | Nog geen krachttraining · Na je eerste krachtsessie zie je hier je sets per spiergroep en je 1RM. | No strength training yet · After your first strength session you'll see your sets per muscle group and your 1RM here. |
| List | Zoek een oefening · Getraind | Search an exercise · Trained |
