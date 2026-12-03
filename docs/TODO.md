# Atlas todo list

One list of everything open, kept by the World Atlas orchestrator (started 2026-12-02). This file
owns the order of work and the open items; tickets stay in `docs/tracker/`, and `State.md` keeps
what merged and the provisional calls. Gathered 2026-12-02 from origin/main 6a583296 (#164),
`State.md`, every tracker issue, the polish notes and the orchestrator notes. Update it in the
same PR as the work it lists.

## 1. In flight

Polish round 2 is closed (Q-05 #163, closing docs #164, 2026-12-02). Running now, in other
sessions (Isak's decisions of 2026-12-03, section 4):

- The real `content/` migration to v2 (`atlas:migrate-v2`), pins brought to the v2 standard and made
  usable and good-looking, and the map pictures kept or compressed losslessly: session
  `atlas-migrate-pins` (local_1958fa98-ae82-44dd-a62c-f3ba084d200f). Don't touch its code.
- Safety tickets R-41..R-43 and arch-2026-11/03, /05, /06: session `atlas-safety-tickets`
  (local_76ef7a08-2967-4c59-bfaf-b156dc2a694f).
- R-44: a WebP map's EXIF and XMP are stripped on the editor upload and in the wizard zip
  (`docs/tracker/rebuild-2026-11/issues/R-44-webp-map-metadata.md`, was in section 3); PR open.
- Branch cleanup (about 150 local branches from merged PRs): yes from Isak; waits on a permission
  (deleting needs his yes; each tip gets an `archive/` tag first, AGENTS.md "Git and deploy").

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
| ADR drafts      | Draft ADR-0005 (editor router, command store) and ADR-0006 (E0-E5 design) from the rebuild plan's phase 4, for Isak to accept                                                                                                                                                                                                                                        | M, docs |

Check before building: eval-2026-10/39 (one canon client), which the 2026-11 improvement loop called largely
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
- `sessionHasWork` counts a world-settings override for any world id.
- Pin anchors differ by about 8 px between editor and player.
- Campaigns on one origin share localStorage, the character key included (from R-35).

## 4. Waiting on Isak

Decided 2026-12-03 (Isak):

- Phone landscape view: parked, unless it turns out to be fundamental. (Mocks: branch
  `polish2-mocks`.)
- Map reveal the first time a player enters a map: maybe. If built, only over the areas set to have
  no fog of war (provisional reading of his words; check it with him before building).
- Run the real `content/` migration: yes (in progress, another session). The details stay as
  decided in R-20: maps without a scale are refused, the ocean lays maps side by side, assets are
  copied in place. Deleting the old `.atlas-campaigns/` afterwards is still his call (also under
  "His own hands").
- Keep pins, bring them to the v2 standard and make them usable and good-looking (in progress).
  This replaces the question about v2 pin `label` and style.
- Keep the map pictures, or compress them losslessly (in progress).
- Clean up old branches: yes; pending a permission.

Decisions:

- Accept ADR-0005 and ADR-0006 once drafted (section 2); they unblock phase 4.
- ADR-0003 addendum (per-map zoom min and max in v2 output; rotation pivot at the centre), both
  provisional.
- H-01: the deploy depends on `atlas:publish`'s exit code.
- The world's new name (audit-2026-10/05); still "Astrath Deep Realm".
- Updates that install themselves, or keep "ask first".
- What scheduled GitHub Actions may still spend (agent-retro/03).
- Vite 8 with Vitest 5, after Tidemarrow (eval-2026-10/07).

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
- Older look-checks on merged work (a bad result becomes a ticket): search (#63), the editor map
  (#64, #67), the missing-bytes toast (#66), the layer path field (#68), zooming pin labels (#70),
  a reload with sound on, desktop and phone (#71), offline in a browser (#78), the Sync panel
  (#79), the Save chip and the conflict notice (#80, #81), the "Sync is off while the repo is
  public" toast on a Sync commit (R-01); the fit on open and no view jump after an editor save
  (Q-02); the editor menu above the map (Q-03); a region card on hover (Q-04); eval-30 (#92): draw
  on two maps, save once, reload, both keep their edits. After #99: delete a pin on map B, switch
  to map A, save, reload; the pin stays gone. After #104: the calm-mode button in the map toolbar
  (look and place). After #105: start a route with the ruler on; one click adds one vertex and no
  ruler point. After #103: rename the world, edit the calendar, Discard all; both go back. After
  #107: change one map's soundscape, switch maps, save; only that map changes.
- Zoom feel (R-32): in `/__canvas?c=main` (and `&rotated=1`), wheel and pinch from the ocean into
  Quessaly, Oskmark and Brindlecross and back out. Does it feel like one zoom; is half a level of
  hysteresis enough and not too much; does the art switching from parent to child read well; does
  a rotated map turning square as you enter it read well.
- Once fog is on: a dark seam between reveals; `featherPx` about 20x wider on scaled layers.
- Sea GPU cost at 2560x1440 (estimated 130-150 MB).

## 5. Later (phases from the rebuild plan; no tickets yet)

The plan is `docs/rebuild-2026-11/plan.md` (brought onto main 2026-12-03).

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
