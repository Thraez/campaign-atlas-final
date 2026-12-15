# Atlas todo list

One list of everything open, kept by the Atlas owner session (since 2026-12-15; before that the
World Atlas orchestrator, started 2026-12-02). This file
owns the order of work and the open items; tickets stay in `docs/tracker/`, and `State.md` keeps
what merged and the provisional calls. Gathered 2026-12-02 from origin/main 6a583296 (#164),
`State.md`, every tracker issue, the polish notes and the orchestrator notes. Update it in the
same PR as the work it lists.

## 1. In flight

Polish round 2 is closed (Q-05 #163, closing docs #164, 2026-12-02). Done 2026-12-03: maps as
lossless WebP (#166), pins on the v2 standard (#172), safety tickets R-41..R-43 and arch-05/06
(section 2), ADR-0005/0006 drafted as Proposed (#173), R-44 WebP metadata strip (#176), R-48 sheet
close clears `entity=` (#177), R-49 Sync follow-ups (#178), R-51 import reload toast (#179). Still
open:

- The real `content/` migration to v2 (`atlas:migrate-v2`): waits on Isak's cutover choice, A or B
  (section 4).
- Built 2026-12-03 but not pushed, reviewed or merged (paused since; the Atlas owner session lands
  them when Isak restarts work, under the merge rule). Their tickets live on these branches (R-47:
  that worktree), not on main yet:
  - R-46 (fog flat shapes), plus the R-45 ticket: local branch `fix-fog-flat-sessionhaswork`.
  - R-52 (player-local storage keyed per campaign): local branch `fix-localstorage-per-campaign`.
  - R-50 (whole-editor tests get time to mount under load): local branch `fix-flaky-editor-tests`.
  - R-47 (pin hygiene): uncommitted edits in worktree `.claude/worktrees/pin-hygiene`.
- R-45 (`sessionHasWork`'s world-settings override): Isak's call; the proposal is in its ticket.
- Branch cleanup (about 150 local branches from merged PRs): yes from Isak; waits on a permission
  (deleting needs his yes; each tip gets an `archive/` tag first, AGENTS.md "Git and deploy").

## 2. Ready to build (ticket exists, plan settled)

Safety and pipeline work: Opus builds and reviews (AGENTS.md, "Models").

| ID              | What                                                                                                                                 | Size    |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ------- |
| R-41            | DONE (#168): dotted routes get the index on `atlas:serve:next`                                                                       | S       |
| R-42            | DONE (#171): publish writes a scans-passed stamp that `atlas:serve:next` requires                                                    | S       |
| R-43            | DONE (#169): `audit-assets` resolves v2 `world.yaml` layer paths                                                                     | S       |
| arch-2026-11/06 | DONE (#170): `prunePlayerAudioPlugin` deleted                                                                                        | S       |
| arch-2026-11/05 | DONE (#174): ids-only `revealed.json`; `.last-published.json` never ships                                                            | M       |
| arch-2026-11/03 | PARKED: the plan is obsolete, because the fog rule lives in `resolveCampaign` (ADR-0004). Two options await Isak, see section 4      | M       |
| ADR drafts      | DONE (#173): ADR-0005 (command store, save routes) and ADR-0006 (E0-E5 screens), both Proposed, for Isak to accept                   | M, docs |

Done 2026-12-03: R-41 (#168), R-42 (#171), R-43 (#169), arch-06 (#170), arch-05 (#174). Maps are now
WebP (#166, lossless, 18.9 -> 13.4 MB). Pin `label` and style are resolved by the proposed ADR-0003
addendum "Pin label and style" (#172). The content migration waits on Isak's cutover choice,
A or B (section 4).

Check before building: eval-2026-10/39 (one canon client), which the 2026-11 improvement loop called largely
superseded by the rebuild.

## 3. Small fixes without a ticket (write one before building)

- Breadcrumb cut mid-word at 768 and 1024 px (found in round-2 Q-04).
- v1 toolbar buttons only 21-23 px wide at 375 px.
- Picker page looks unrelated to the atlas.
- Leaflet's wheel zoom-out animation can show the clip edge briefly (round-2 Q-02, not fixed).
- Sync follow-ups from R-14: R-49 is done (#178) except item 3, the notes-before-sync-map ordering
  (`SyncMapNotSavedError` without a DM build; finding and a proposal in R-49): a design call for
  Isak; sync-map lock edge cases.
- Fog editor: refuse fog shapes that go flat after integer rounding (R-46, built, not landed; see
  section 1).
- `sessionHasWork` counts a world-settings override for any world id (R-45, Isak's call).
- `useMdImportFlow.ts` has two identical reload try/catches (`src/atlas/import/`); they could share
  a helper (optional follow-up from the #179 review).
- Pin anchors differ by about 8 px between editor and player.
- Campaigns on one origin share localStorage, the character key included (from R-35; R-52, built,
  not landed; see section 1).
- Derive `PIN_PRESET_IDS` from `PIN_PRESETS`, or add a test that they match.
- Tighten the `PIN_COLOR` regex.
- The migration's refusal message should give a hint.
- Escape doesn't close the side note: not reproduced in R-48 (the aside and the sheet both close
  on Escape in tests); needs where it was seen (page, width, what had focus).
- An unpaired `%%`, `{{secret:}}` or `:::dm` in a pin label passes the strict build (only caught at
  publish).
- Editor UI tests flake under load (`world-yaml-conflict-recovers.test.tsx`, discard-all-world-settings);
  they pass when run alone. R-50, built, not landed; see section 1.
- R-42 follow-ups: the publish lock, and per-request cost of the stamp check.
- arch-05 follow-up: the baseline is the local HEAD.

## 4. Waiting on Isak

Decided 2026-12-03 (Isak):

- Phone landscape view: parked, unless it turns out to be fundamental. (Mocks: branch
  `polish2-mocks`.)
- Map reveal the first time a player enters a map: maybe. If built, only over the areas set to have
  no fog of war (provisional reading of his words; check it with him before building).
- Run the real `content/` migration: yes; waits on the cutover choice below. The details stay as
  decided in R-20: maps without a scale are refused, the ocean lays maps side by side, assets are
  copied in place. Deleting the old `.atlas-campaigns/` afterwards is still his call (also under
  "His own hands").
- Keep pins, bring them to the v2 standard and make them usable and good-looking: done (#172).
  This replaces the question about v2 pin `label` and style.
- Keep the map pictures, or compress them losslessly: done (#166, lossless WebP).
- Clean up old branches: yes; pending a permission.

Waiting on Isak's choice ("the owner" in older notes means Isak):

- arch-2026-11/03 (editor player-lens), parked: choose (1) lens-only: `projectMapForPlayer` takes a
  `FogOverlay` and `isLit`, and the dead branches are dropped; or (2) the lens uses `resolveCampaign`.
- The cutover choice: the real `content/` migration is the live cutover, because publish only builds
  v1 and the old editor and Sync write v1. (A) migrate and switch the live site now, with editing
  frozen until phases 4-6 bring the new editor; or (B) migrate at the phase-6 cutover, with the new
  editor. Recommended: B.
- Accept the ADR-0003 addendum "Pin label and style" (proposed, #172).

Decisions:

- Accept ADR-0005 and ADR-0006 (Proposed, #173; their open questions are in the ADRs); they unblock
  phase 4.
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

- The stale prettier reformat in the main checkout (COMMANDS.md, README.md, State.md, from
  2026-11-11) is now a stash, so main could pull (2026-12-15): `stash@{0}`, "stale-docs-2026-11-11".
  Drop it when convenient; main has newer versions of all three files.
- `stash@{1}` in the main checkout ("pre-2026-11-07 local edits", the `.claude/settings.json`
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
