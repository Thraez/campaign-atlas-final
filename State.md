# State

Updated 2026-12-24. What waits and what comes next, in order: `docs/TODO.md`. Earlier history (phases 0-3,
the polish rounds, the PR list, the provisional calls of phase 3): this file before this date, in git.

## Where it stands

- **Live site:** still schema v1, from `main`. Nothing has been merged since PR #180.
- **Merged into `main`:** phases 0-3, both polish rounds and the fixes up to R-51. The viewer on `main` knows
  the ocean, map trees and campaign links; only the test world uses them.
- **Built, waiting for its pull request:** the work of tickets R-52 to R-95 is on the branch `phase6-all` (not
  R-70, see below, or R-80, which is for after the switch). That is the new editor, story pages, campaigns, areas and fog, notes and secrets, Sync, preview and publish,
  player polish, the player-safety reviews, speed at size, faster tests and package updates. The full gate
  passed on it with the last package updates (R-95).
- **The switch to schema v2 and the new editor (R-67):** prepared and rehearsed on the branch
  `phase6-switchover`. Waits for its own pull request.
- **Removing the old editor (R-70):** built on the branch `phase6-retire-editor`. Waits for its own pull
  request, after the switch.
- **Documents (R-98):** a DM guide (`docs/DM_GUIDE.md`) and the other docs brought up to date, on
  `phase6-guide`. It describes the switched atlas.
- **In work on their own branches:** R-96 and R-97.
- **Private hosting (H-01 to H-04, ADR-0007):** built and off. The owner's clicks are open
  (`docs/PRIVATE-HOSTING.md`). Until then the repo is public and Sync writes nothing.

## Rebuild phases

The plan is `docs/rebuild-2026-11/plan.md` (ADR-0002); the tickets are in `docs/tracker/rebuild-2026-11/`.

| Phase                        | State                                                    |
| ---------------------------- | -------------------------------------------------------- |
| 0-3 Guard, spine, v2, canvas | merged                                                   |
| 4 Editor core, 5 Story       | built (R-60, R-61), waits for merge and the owner's look |
| 6 Editor jobs and cutover    | built (R-62 to R-93); the switch waits (R-67)            |
| H Private hosting            | built, off                                               |
| 7 Retire the old editor      | built (R-70), waits for the switch                       |
| T Tiles                      | only if a real map is slow on a phone                    |

## Known before going live

- A secret for one character doesn't reach a site that GitHub builds: the players' keys stay on the DM's
  computer. Password secrets work. See `docs/KNOWN_LIMITATIONS.md`.
- A public GitHub Pages site holds one campaign (`pagesCampaign`). Others need private hosting.
- Package updates left: major versions of development tools only (R-95).
- Not tried: a real iPhone, Safari, a screen reader, a real vault end to end.
