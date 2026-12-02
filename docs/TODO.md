# Atlas todo list

One list of everything open, kept by the World Atlas orchestrator (started 2026-12-02). This file
owns the order of work and the open items; tickets stay in `docs/tracker/`, and `State.md` keeps
what merged and the look-checks. Gathered 2026-12-02 from origin/main b6bbd10d (#163),
`State.md`, every tracker issue, the polish notes and the orchestrator notes. Update it in the
same PR as the work it lists.

## 1. In flight

| What                                                                 | Where                                 | Next                                                 |
| -------------------------------------------------------------------- | ------------------------------------- | ---------------------------------------------------- |
| Round-2 closing docs (`round2.md`, progress table, State.md section) | branch `polish-round2-close` 7ebd0c84 | Apps orchestrator is landing it, with #163 filled in |

Round-2 Q-05 (toggles answer) merged as #163 on 2026-12-02.

## 2. Ready to build (ticket exists, plan settled)

Safety and pipeline work: Opus builds and reviews (AGENTS.md, "Models").

| ID              | What                                                                                                                                                                                                                                                                                                                                                                 | Size    |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| R-41            | A dotted tag (`/atlas/tag/v1.2`) gives a 404 on `atlas:serve:next`                                                                                                                                                                                                                                                                                                   | S       |
| R-42            | Publish writes a scans-passed stamp; the local server refuses to serve without it                                                                                                                                                                                                                                                                                    | S       |
| R-43            | `audit-assets` reads v2 `world.yaml` layer paths (today every `publish:next` prints 8 false BROKEN REF lines)                                                                                                                                                                                                                                                        | S       |
| arch-2026-11/06 | Delete `prunePlayerAudioPlugin` (redundant)                                                                                                                                                                                                                                                                                                                          | S       |
| arch-2026-11/05 | "Recently revealed" 404s on the live site; publish an ids-only `revealed.json`                                                                                                                                                                                                                                                                                       | M       |
| arch-2026-11/03 | Editor player-lens ignores fog `conceals` and keeps character-locked pins                                                                                                                                                                                                                                                                                            | M       |
| Tracker tidy    | Close stale statuses (R-02/03/04, R-36, R-38 = P-03, R-39 = P-01, arch-01/02/04/07/08, arch-09 (built in R-03), eval-44, round-2 Q-03 note); add `arch-2026-11` and `rebuild-2026-11` to `docs/tracker/README.md` and drop its stale eval-before-tidemarrow notes; bring `State.md` past 2026-11-11 and trim its "Open work" and "Waiting on Isak" to a pointer here | S, docs |
| ADR drafts      | Draft ADR-0005 (editor router, command store) and ADR-0006 (E0-E5 design) from the rebuild plan's phase 4, for Isak to accept                                                                                                                                                                                                                                        | M, docs |

Check before building: eval-2026-10/39 (one canon client), which `State.md` calls largely
superseded by the rebuild.

## 3. Small fixes without a ticket (write one before building)

- Breadcrumb cut mid-word at 768 and 1024 px (found in round-2 Q-04).
- v1 toolbar buttons only 21-23 px wide at 375 px.
- Picker page looks unrelated to the atlas.
- Leaflet's wheel zoom-out animation can show the clip edge briefly (round-2 Q-02, not fixed).
- Sync follow-ups from R-14: the map-import wizard still reads `defaultWorldId`; Sync writes notes
  before saving the sync map (`SyncMapNotSavedError` without a DM build); sync-map lock edge cases;
  `useMdImportFlow.ts:260` ends in a generic "Import failed" toast.
- Fog editor: refuse fog shapes that go flat after integer rounding.
- WebP map EXIF/XMP survive the editor upload and the wizard zip.
- `sessionHasWork` counts a world-settings override for any world id.
- Pin anchors differ by about 8 px between editor and player.
- Campaigns on one origin share localStorage, the character key included (from R-35).

## 4. Waiting on Isak

Decisions:

- Accept ADR-0005 and ADR-0006 once drafted (section 2); they unblock phase 4.
- Landscape map on a phone (recommended: keep the whole-map view). Mocks: branch `polish2-mocks`.
- Map reveal the first time a player enters a map (recommended: a 1.2 s fog lift, first time
  only, or skip it).
- Run the real `content/` migration (`atlas:migrate-v2`), and the details: maps without a scale
  are refused, the ocean lays maps side by side, assets are copied in place. Delete the old
  `.atlas-campaigns/` afterwards?
- v2 has no pin `label` or pin style: keep or drop?
- ADR-0003 addendum (per-map zoom min and max in v2 output; rotation pivot at the centre), both
  provisional.
- H-01: the deploy depends on `atlas:publish`'s exit code.
- The world's new name (audit-2026-10/05); still "Astrath Deep Realm".
- The 19 MB of live map pictures: optimize now or wait for Tidemarrow.
- Updates that install themselves, or keep "ask first".
- What scheduled GitHub Actions may still spend (agent-retro/03).
- Vite 8 with Vitest 5, after Tidemarrow (eval-2026-10/07).
- Branch cleanup: about 150 local branches from merged PRs (deleting needs his yes; each tip gets
  an `archive/` tag first).

His own hands:

- An `.atlas-campaigns/` with no `.atlas-campaigns-root` marker: delete it once.
- Agents were denied reads under `node_modules` (an unknown deny rule): worth a look.
- Follow `docs/PC-CLEANUP.md` (turn the old routines off first).

- Revert the prettier reformat in his main checkout (COMMANDS.md, README.md, State.md); agents
  are refused it.
- `stash@{0}` in the main checkout ("pre-2026-11-07 local edits", the `.claude/settings.json`
  change dropping the `atlas:publish` ask rule): keep or drop.
- Four vault notes with an unclosed DM block: blood-moon-circle, the-sovereign-eternal,
  sister-peline-thrace, the-penitent-of-harkafell.

Look and test on real hardware (local v2 sites: `npm run atlas:publish:next`, then
`atlas:serve:next`, picker on 127.0.0.1:4300):

- Polish rounds 1 and 2 (P-01..P-08, round-2 Q-01..Q-05): a real phone, Safari, Firefox, real
  pinch, retina trackpad wheel, Windows scaling.
- Older look-checks in `State.md`, "Waiting on Isak".
- Once fog is on: a dark seam between reveals; `featherPx` about 20x wider on scaled layers.
- Sea GPU cost at 2560x1440 (estimated 130-150 MB).

## 5. Later (phases from the rebuild plan; no tickets yet)

The plan lives on branch `rebuild-plan-2026-11` (`docs/rebuild-2026-11/plan.md`), never merged.

- Phase 4, editor core: router, command store, E0-E5, place pin, E9, draw route with distance and
  time. Blocked on ADR-0005/0006.
- Phase 5, story on v2: region card and story panel, monument strip, people and Inside lists, route
  labels, deep links, Browse, Timeline, Credits, Landing (they still read `worlds[0]`).
- Phase 6: E6-E8, E10 Sync, E11-E13, the parity list, cutover.
- Phase H, private hosting: H-01..H-04 (Cloudflare Pages, Access, repo private), ADR-0007. Blocks
  tidemarrow/01.
- Tidemarrow (the main goal): tidemarrow/01 first real Sync, /02 Tidemarrow map, /03 remove the
  Astrath sample. Tickets ready, blocked by phase H.
- Phase 7, retire: the old editor, the v1 path, the down-migration.
- Phase T, tiles: only if a real map over about 8k px is slow on a phone (ADR-0008).
- Deferred polish candidates (`docs/polish-2026-11/plan.md`, "Round 2") that wait for phase 5:
  Timeline empty state and the bare "No matches."; the place panel's doubled close icon on phones,
  no motion on open, hard line breaks; Browse and Timeline headers crushed at 375 px.
- `KNOWN_LIMITATIONS.md` "not yet": tile pyramid, `atlas.json` loaded whole, pin clustering at
  200+ pins, region fill patterns.

## Notes

- Round-2 polish reused the IDs Q-01..Q-04 from rebuild phase 0 (#112-#115). Say "round-2 Q-01".
- R-37..R-40 were built as P-02, P-03, P-01, P-04; R-41..R-43 are the real leftovers.
