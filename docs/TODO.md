# Atlas todo list

One list of everything open, kept by the Atlas owner session. This file owns the order of work; tickets are
in `docs/tracker/`, `docs/RELEASE.md` says what is needed for which release, and `State.md` where things stand. Updated 2026-12-25. Older lists: git history.

## 1. Waits for the owner

In this order:

1. Use the new editor on the real atlas (`npm run dev`, `/atlas/edit`; the guide is `docs/DM_GUIDE.md`).
2. Remove the old editor (R-70, branch `phase6-retire-editor`), once the new one is trusted.
3. Private hosting, H-02 to H-04 (`docs/PRIVATE-HOSTING.md`). Blocks Sync and Tidemarrow.

Look and test on real hardware: the editor and a player site on a real phone (iPhone and Android), Safari,
Firefox, pinch, a retina trackpad, Windows scaling, the zoom handoff and the sound. The editor is at
`/atlas/edit` (`npm run dev`).

Decisions:

- Secrets for one character: GitHub builds don't have the players' keys, so those secrets are left out.
  Recommended: a ticket that gives the build the keys in a safe way (a GitHub secret), or takes "For one
  character" off the screen until then.
- The world's new name (audit-2026-10/05).
- Updates that install themselves, or keep "ask first".
- What scheduled GitHub Actions may still spend (agent-retro/03).
- A map reveal the first time a player enters a map: maybe, only over areas without fog of war. Check with him
  before building.
- Vite 8 with Vitest 5, after Tidemarrow (eval-2026-10/07).
- arch-2026-11/03 (editor player lens): probably closed by the new editor and R-70; close it then.

Housekeeping, his own hands: old branches (yes given, waits on a permission; each tip gets an `archive/` tag
first), the two old stashes in the main checkout, an `.atlas-campaigns/` with no root marker, `docs/PC-CLEANUP.md`,
and four vault notes with an unclosed DM block (named in this file's history).

## 2. In work

- R-104 (a picture named `.fog.png` skips one check). Small.

## 3. Next

The order and the dates are in [`RELEASE.md`](RELEASE.md).

1. The release polish round, on `release-polish`.
2. Secrets for one character on a site GitHub builds, or off the screen.
3. Private hosting (H-02, H-03, H-04), once the owner has done the steps; by about 22 January.
4. Tidemarrow, the main goal: tidemarrow/01 first real Sync, /02 the map, /03 remove the Astrath sample.
5. A first session at the table with the real atlas, then what it shows.
6. R-70 steps 2 to 4, after its step 1 is merged.
7. R-80, integrations.

## 4. Small fixes without a ticket (write one before building)

- Sync: the notes-before-sync-map ordering (R-49, item 3): a design call.
- After `npm run atlas:new --replace`, the Fog panel can show the old atlas's last publish date, because the
  first campaign keeps the id `main`.
- The check against "first world" code misses `src/` (R-79 world-7); R-70 step 4 covers it.

## 5. Later

- Tiles (ADR-0008), only if a real map over about 8,000 px is slow on a phone.
- From `docs/KNOWN_LIMITATIONS.md`: pin clustering past about 200 pins, `atlas.json` loaded whole, region fill
  patterns.
- Polish candidates: `docs/polish-2026-11/plan.md`, "Round 2".
