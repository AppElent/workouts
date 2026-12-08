# Web shell navigation — final study companion (APP-1227)

Approved by Eric on a decision card, 8 Dec 2026 ("Goedkeuren"), with the recommended choices 1A, 2 and 3.

- Canvas: [Foundry — Web shell](https://claude.ai/artifact/YCAhJ5AEDj8L5a7Cv4Hu2M), page `APP-1227 ronde 1`.
- Artboards: [`navigation_final/`](navigation_final/), each phone screen in light and dark:
  - `Main.dc.html`: Home at 390 px.
  - `Train-A.dc.html`: the Trainen hub, idle and with an active session (selected).
  - `Train-B.dc.html`: the subtab alternative (not selected; kept for the record).
  - `History.dc.html`: Geschiedenis filled.
  - `History-states.dc.html`: loading, empty, error and load-more/end states at 320 px.
  - `Desktop.dc.html`: sidebar and Geschiedenis table at 1280 px.
  - `Polish.dc.html`: bottom bar at 320 px (NL/EN), disabled button, sign-out button, link colour.

The artboards use the web runtime tokens from `src/styles.css`; runtime tokens own shipped values.

## Decisions

1. **Five main items**, the same as the iPhone: Home, Trainen, Oefeningen, Voortgang, Profiel (en: Home, Train, Exercises, Progress, Profile). Training hosten stays out of the navigation (APP-437).
2. **Trainen is a hub page (choice 1A)**, like Training on the iPhone: an active-session banner ("Training bezig" with Hervatten) when one runs, the Nieuwe training card, Starten vanuit routine, then rows to Routines, WODs and Geschiedenis with counts. Every Trainen page is within two taps. No subtab bar.
3. **Bottom bar up to 768 px** (now 640 px); from 768 px the sidebar, with Trainen as a group: Loggen, Routines, WODs, Geschiedenis. No label truncates at 320 px (64 px per item).
4. **Geschiedenis (choice 2)**: strength sessions only, grouped by month (uppercase month heading), newest first. Row: name (routine name, or "Training 3 dec" when unnamed), `date · duration · sets`, volume right-aligned, chevron; tap opens the session. Breadcrumb `Trainen › Geschiedenis`. Pagination with a "Meer laden" button, not infinite scroll. Desktop shows a table: Datum, Duur, Sets, Volume.
5. **States**: loading = skeleton rows (`aria-busy`); empty = "Nog geen trainingen" with "Afgeronde krachttrainingen verschijnen hier, de nieuwste bovenaan." and a Training starten button; error = the shared fallback, "Geschiedenis laden is mislukt" / "Controleer je verbinding en probeer het opnieuw." / "Opnieuw proberen"; load more busy = disabled "Laden…" with spinner; end = "Dit is je eerste training. {n} in totaal."
6. **Home**: no cancelled sessions in Recente trainingen; rows show name, `date · duration · sets` and volume; an "Alle trainingen" link to Geschiedenis.
7. **Scope note (choice 3)**: one quiet `surface-2` panel at the bottom of Home with a phone icon: "Voeding en hardlopen vind je in de Foundry-app voor iPhone." (en: "Nutrition and running are in the Foundry app for iPhone."). No App Store link until APP-54; not in the sidebar footer.
8. **Polish**:
   - The Foundry anvil mark (`public/logo192.png`) replaces the "W" in the sidebar.
   - Disabled buttons use a `surface-2` fill with `text-faint` text, never the lime at 50 % opacity: new tokens `--disabled-fill` and `--on-disabled`. With an active session, the start button reads "Rond eerst je training af" (en: "Finish your current session first").
   - Afmelden is a plain secondary button, without the dashed border.
   - Links are always `accent-ink`, underlined on hover and focus.

## Copy (NL / EN)

| NL | EN |
| --- | --- |
| Trainen | Train |
| Geschiedenis | History |
| Alle trainingen | All sessions |
| Training bezig · Hervatten | Session in progress · Resume |
| Nieuwe training · Lege training starten | New session · Start empty session |
| Starten vanuit routine | Start from routine |
| Meer laden · Laden… | Load more · Loading… |
| Nog geen trainingen | No sessions yet |
| Afgeronde krachttrainingen verschijnen hier, de nieuwste bovenaan. | Finished strength sessions appear here, newest first. |
| Geschiedenis laden is mislukt | Couldn't load history |
| Controleer je verbinding en probeer het opnieuw. · Opnieuw proberen | Check your connection and try again. · Try again |
| Dit is je eerste training. {n} in totaal. | This is your first session. {n} in total. |

## Bindings

- `src/components/navItems.ts`: five items; Trainen groups Loggen, Routines, WODs and Geschiedenis for the sidebar.
- `src/components/BottomTabBar.tsx`: `sm:hidden` → `md:hidden`; `AppShell`/`Sidebar` breakpoints to match.
- `src/components/Sidebar.tsx`: anvil mark instead of "W"; Trainen as a group.
- New route for Geschiedenis (`/train/history`, or `/log/history` if `/log` stays the hub); the build decides whether `/log` becomes `/train` with a redirect.
- `convex/workoutSessions.ts` `listRecent`: exclude cancelled sessions, return sets and volume.
- History query: paginated, strength only, with sets and volume computed in the query (no schema change); `activities.list` with sport `strength` can be extended for this.
- `src/styles.css`: `--disabled-fill`, `--on-disabled` in light and dark.
- AuthButton (Afmelden): drop the dashed border.

## Verify

320, 390, 767, 768 and 1280 px in light and dark, NL and EN; keyboard through the bottom bar, sidebar group and "Meer laden"; each History state. Compare with the artboards.
