# R-68 The atlas stays usable as the world grows

Status: done (merged 2026-12-25)
Blocked by: none
Size: M
Branch: `phase6-scale`
Model: Opus

An invented v2 atlas of 10 worlds, 210 maps, 5,000 notes, 5,000 pins (600 on one map), 800 routes,
1,000 areas and 6 campaigns was built, published, edited and read. What was slow is fixed.

## Before and after

One Windows desktop, shared with other work, so read these as sizes, not exact times.

| What                                                           | Before                                             | After              |
| -------------------------------------------------------------- | -------------------------------------------------- | ------------------ |
| Player build, all 6 campaigns                                  | 200 s                                              | 45 to 63 s         |
| Memory of that build, at most                                  | 787 MB                                             | 821 to 834 MB      |
| Safety scans, one campaign (both layouts, and the shared ones) | 263 s                                              | 46 s               |
| Publish, all 6 campaigns                                       | not timed whole; about half an hour from its parts | 11 min 43 s        |
| Editor: an edit with a map or pin picked, until it shows       | 0.7 to 1.1 s, frozen                               | 0.06 to 0.2 s      |
| Editor: longest freeze after that edit                         | the same 0.7 to 1.1 s                              | mostly under 0.2 s |
| Browse with 3,800 notes, until ready                           | 3.1 s                                              | 0.7 s              |

Fine as they were: the site opens in 1 to 2 s; the map with 600 pins opens in under 1 s; zooming
there takes 0.5 to 0.7 s, a click on a pin and each letter typed in search under 0.2 s. The editor
loads in 2 to 3 s and saves by itself. One campaign's `atlas.json` is 11.5 MB (1.5 MB gzipped) and
its search index 4.9 MB (0.9 MB gzipped).

## Where things are

- `scripts/dev/generate-scale-world.ts` writes the invented atlas into an empty folder outside the
  repo. Run it from the repo root: `npx tsx scripts/dev/generate-scale-world.ts --out <folder>`.
- Build: `notesShippingNowhere.ts` looked through every note for every note; it has an index now. A
  body that is the same in several campaigns is sanitized once per run (`ProjectionContext.sanitized`).
- Scans: `check-derived-secrets.ts` ran one search of the whole text per secret name. It now first
  checks that every word of the name is in the text at all, and only then runs the same search.
  `audit-assets.ts` read a world's `world.yaml` again for each of its notes; now once.
- `resolveCampaign.ts` and `polygon.ts`: lookups in place of searches, and shapes far apart are not
  compared edge by edge. Same answers.
- Editor: `EditorPage.tsx` shows the edit first and works out what each campaign sees after it, one
  campaign at a time.
- Browse: `src/atlas/browse/CardList.tsx` leaves cards far down the page out until they are near.

## Provisional calls (for Isak's look)

1. The "hidden from this campaign" marks can be up to a second or so behind an edit in an atlas this
   big. Deleting an area still checks the newest state.
2. Browse shows every card at once up to 300 notes. Above that, the browser's own Ctrl+F only finds
   cards that have been near the screen; the Filter box finds all. A letter jumps there without gliding.
3. No pin clustering: 600 pins are fast, but crowded to look at when zoomed out.
4. `atlas.json` stays one file. `docs/KNOWN_LIMITATIONS.md` has the numbers for both.

## Still slow

- Publish is about 2 minutes per campaign at this size, and grows with campaigns times notes. The
  isolation scan is the largest scan left (12 to 14 s for each of a campaign's two folders).
- Deleting an area takes about half a second, because it checks what every campaign now sees.

## Checked

- The six stores built before and after the build and scan changes were the same, file by file, apart
  from the build time in them (the first invented atlas, 1,063 files).
- Old and new `resolveCampaign` gave equal results for all 6 campaigns, and the old and new geometry
  for 400,000 random shapes.
- The word check folds letters as the search does for every Unicode letter with a case (a test keeps
  this).
- Tests: `derived-secret-scan.test.ts`, `CardList.test.tsx`, and the existing build, content,
  isolation, resolver, Browse and editor model tests.
- The viewer and the editor in headless Chrome, driven by a script: also adding and deleting a
  campaign, deleting an area, and undo.

Not checked: phones, slow connections, and real map pictures (the invented ones are small).
