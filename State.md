# State

Updated 2026-12-31. What waits and what comes next, in order: `docs/TODO.md`. Earlier history (phases 0-3,
the polish rounds, the PR list, the provisional calls of phase 3): this file before 2026-12-24, in git.

## Where it stands

- **Live site:** schema v2, built from campaign `main` (R-67, PR #187, 2026-12-25). Players have the same 3 notes, 3
  pins and map images as before.
- **The editor** at `/atlas/edit` is the new one. Everything up to R-120 is in `main` (PRs #181 to #198): Sync goes by the
  vault's folders, and all hidden parts are in one list (R-118).
- **One sea and one canvas:** the real world is six lands on one ocean, each a map of its own, blended into calm water (R-122). One
  zooms from the ocean into the deepest map without a door, with the pins and names of every map in sight (R-123, #206, #208), and
  the picture at the spot says how close one gets (R-125). Sound follows the zoom the
  same way, and the ocean has one of its own: the hum (R-123 part 3). The table window is a second window for the big screen that shows only what one campaign's players may see and
  follows the DM (R-123 part 5, built). For Isak's look: the water, the zoom, and when a map's outline,
  name and picture appear; and to hear: the sound.
- **Live since 2026-12-31:** everything up to PR #217: the drags that end at the ocean's edge (#215), the map that keeps its place at a new
  screen size (#216), painted names while zooming (#217), one name on pin and card,
  joined lines, comments kept in `world.yaml` and three towns, hidden at first (#218). Then: a tick to show a
  city and no outline over it (#219), soft city edges in the editor from the start, with names kept whole at the screen's edge
  (#220), a city's name that grows with its picture and goes once one is close (#221),
  and three small fixes, the first that a pin on a phone keeps the story sheet and an opened secret (R-126, #222).
  Players see the three cities: Xhalteah, Dustbank and "The Unseen City", whose real name Isak fills in later.
  After that the old editor's removal (#224) and four small fixes, one that the table window goes dark after a broken connection if another version is up (R-127, #225).
  Then a side for a city's name, so that it covers no painted one (R-128, #226), and three fixes for the DM: comments in
  `world.yaml`, a town's blended picture in the DM's own views, and search by a pin's name (R-129, #227).
- **The new editor was played through (2026-12-31)** on a copy of the real content: every job worked and undo gave each file back. What
  got in the way is fixed in R-130. Sync, campaigns, keys and the map tree were played after that: R-131. Its review found two more gaps: R-132.
  All live and checked (#228 to #230). Nothing is being built. Next, waiting for Isak's choice: a trial Sync on a copy of the real vault, or
  more small fixes (`docs/TODO.md`).
- **Way back:** revert PR #187. A backup of the content from right before the switch is in `backups/` on the DM's
  computer (`npm run atlas:backup` makes one).
- **The old editor is gone (R-70):** page and server side, on the owner's word of 2026-12-31. The v1 build, the
  migration and `--down` stay for now, so there is a way back (`docs/WORKFLOWS.md`, "Back to the old editor").
- **GitHub builds on Linux**, the DM works on Windows. Four tests failed only there (R-101), so a green gate on
  Windows is not yet a publish: look at "Publish Atlas" after each merge.
- **Private hosting (H-01 to H-04, ADR-0007):** built and off. The owner's clicks are open
  (`docs/PRIVATE-HOSTING.md`). Until then the repo is public and Sync writes nothing.

## Rebuild phases

The plan is `docs/rebuild-2026-11/plan.md` (ADR-0002); the tickets are in `docs/tracker/rebuild-2026-11/`.

| Phase                        | State                                        |
| ---------------------------- | -------------------------------------------- |
| 0-3 Guard, spine, v2, canvas | merged                                       |
| 4 Editor core, 5 Story       | merged                                       |
| 6 Editor jobs and cutover    | merged and switched over (R-67)              |
| H Private hosting            | built, off                                   |
| 7 Retire the old editor      | steps 1 and 2 done; the v1 path stays (R-70) |
| T Tiles                      | only if a real map is slow on a phone        |

## Known gaps

- A secret for one character reaches a site that GitHub builds only once the owner has put the players' keys on
  GitHub (R-105, steps in `docs/DM_GUIDE.md`).
- A public GitHub Pages site holds one campaign (`pagesCampaign`). Others need private hosting.
- Package warnings left: 6, all in tools for tests and the build (R-95).
- Not tried: a real iPhone, Safari, a screen reader, a real vault end to end.
