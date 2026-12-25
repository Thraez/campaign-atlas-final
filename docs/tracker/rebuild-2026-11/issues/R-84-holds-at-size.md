# R-84: the atlas holds at size

Status: done (merged 2026-12-25; the independent review came after, see R-103). Part 1 is the build and the scans; part 2 the phone, the editor, the limits and
the small test.
Branch: `phase6-size`

An invented world of some 2,000 notes, 50 maps and 5 campaigns (`scripts/dev/generate-scale-world.ts`,
`scripts/dev/scaleWorld.ts`), to find what gets slow and set limits.

## Built

- **Publish check:** looks things up in a table instead of searching the whole list for each one.
- **Build:** character secrets are sealed at the same time instead of one after another.
- **Scans:** the campaign scan skips the decoding of plain text that has nothing to decode, and looks at a text
  that is there many times once. The scan for hidden names does the same with words.
- **Character key on a phone:** all of a character's secrets are tried at the same time (also in R-79; one version
  kept).
- **Editor:** links into a note are worked out once per change, not at every letter. Typing compares fewer notes.
- **A big picture:** the advice in its warning is in plain words.
- **Publish check, part 2:** four more places looked up in a table instead of searched: a note for its secrets, a
  map's file, a note's title, and who each map, area and route ships to. On the big world all 237 warnings and every
  "who gets it" are the same, byte for byte, before and after. It saves little today (1.5 to 1.3 s).
- **Build, part 2:** the areas, fog and routes are sorted by map once, not searched for each map.
- **A small version as a normal test:** `src/test/build/holds-at-size.test.ts`, about 15 s (see below).

## Measured

|                                      | Before         | After, part 1 | After, with R-85 |
| ------------------------------------ | -------------- | ------------- | ---------------- |
| Publish of all 5 campaigns, 76 scans | 795 s          | 639 s         | 293 s            |
| of which the scans                   | 326 s          | 230 s         | 108 s            |
| of which one site build              | not kept       | 43 to 56 s    | 19 to 24 s       |
| Atlas build, all 5 campaigns         | not kept       | 149 s         | 71 s             |
| Most memory (the scans)              | 1.5 GB         | 1.5 GB        | 1.4 GB           |
| Scans that failed                    | 18 (see below) | none          | none             |

The computer was busy in the first two runs and nearly free in the last. **Don't read the last column as a gain of
the code**: the site builds didn't change and are twice as fast there too. The fair figures are the scan of one
store with the old and the new code, one right after the other: from 16 to 12 s, 8 to 5 s, 10 to 9 s, and once a
little slower (9.2 and 9.8 s). With 420 planted names: 16 to 9 s and 10 to 8 s.

## The players' site on a phone

Headless Chrome, 390 x 844, processor slowed four times, the site of one campaign from this computer with the text
files packed (gzip) as the host sends them. "Slow line" is 9 Mbit with 170 ms delay. Each run was made twice. Two
other agents used the computer: **read the figures as rough.**

| What                                           | Measured                  | Limit          |
| ---------------------------------------------- | ------------------------- | -------------- |
| First screen with the world names, full speed  | 2.4 to 2.5 s              | 4 s            |
| The same on the slow line                      | 2.6 s                     | 4 s            |
| First load without the map pictures            | 1.25 MB (atlas.json 0.9)  | 1.5 MB         |
| First load with the two world maps             | 33 MB, there after 34 s   | 5 MB (not met) |
| Longest block while loading                    | 0.4 to 0.5 s              | 1 s            |
| Search opens                                   | 0.07 to 0.14 s            | 0.5 s          |
| Search, one letter                             | 0.07 to 0.2 s             | 0.3 s          |
| Picking a result (opens another map)           | 0.8 to 1.2 s              | 2 s            |
| The crowded map (200 pins) until the pins show | 3.1 s, one block of 1.6 s | 4.5 s          |
| Drag the map / zoom / tap a pin there          | 0.9 / 0.2 to 0.7 / 0.9 s  | 1.5 s each     |
| Browse (1,515 entries)                         | 2.1 s, one block of 0.6 s | 3.5 s          |

The drag figure includes the drag itself (about a quarter of a second).

## The editor with the big world

Desktop size, not slowed, the dev server on this computer. Run twice.

| What                                     | Measured                         | Limit                     |
| ---------------------------------------- | -------------------------------- | ------------------------- |
| Open, first time after the server starts | 8 s                              | 15 s                      |
| Open later                               | 1.0 to 1.7 s                     | 4 s                       |
| Find: open, and each letter              | 0.07 s, under 0.02 s             | 0.1 s each                |
| Open the crowded map                     | 0.15 to 0.18 s                   | 0.5 s                     |
| Type in a note of 14,000 letters         | 0.03 s a letter, at worst 0.1 s  | 0.05 s usual, 0.2 s worst |
| Pick a pin / drop it after moving        | 0.1 s / 0.26 to 0.31 s           | 0.5 s                     |
| Undo (the pin, the typing)               | 0.06 to 0.12 s                   | 0.3 s                     |
| "Saved" shows, after a move or typing    | 0.2 to 1.6 s (waits for a pause) | 3 s                       |
| Publish all 5 campaigns with the scans   | 5 to 11 min (part 1)             | 10 min                    |

Undo of the moved pin and of the typing left every file as it was, byte for byte. Nothing in the editor is slow.

## The small version as a test

The same invented world is written twice, the second four times the first (60 and 240 notes, 8 and 32 maps). Build,
campaign scan, publish check and editor (open, type, move a pin, undo, save) run on both while V8 counts how often
each function and loop of `src/` and `scripts/` runs. The clock is not asked.

It fails when a step counts more than 5.6 times as much for 4 times the atlas, or when one place that runs more than
2,000 times counts more than 8 times as much. Checked by putting four old searches back: the test failed for each.

The same test compares who gets each note, map, area and route with a plain search. That each note keeps its own
secrets, though all are sealed at the same time, is in `src/test/secrets/build-character-keys.test.ts`.

It does not see what runs inside one call (`includes`, a regular expression, a library), and it leaves out the loop
that paints fog pixel by pixel.

## Found, not fixed

1. **The ocean loads every world map at full size.** `OceanMap` (`src/atlas/canvas/CanvasLayers.tsx`) draws each
   world's own pictures. Here that is 32 MB for two small boxes; names and taps work while they load. The invented
   pictures are made heavy on purpose, and the pictures in `content/` today are under 0.5 MB, so no player has this now.
   Proposed: the build also writes a small copy of each world map (longest side about 2,048) for the ocean view, after
   the fog is painted out, listed and scanned like the other pictures; the full one loads on zooming in. It changes
   what is published, so it wants its own ticket.
2. **200 pins block a slowed phone for 1.6 s,** and their names lie on top of each other when zoomed out. Leaflet
   places each pin and name one at a time and measures the page in between. Proposed: show names only from a zoom
   level up on crowded maps, or add the pins in small groups.
3. **Searches that grow faster than the atlas,** all cheap at this size, named in the test's `KNOWN` list:
   the hidden pins in the campaign scan
   (`structuralFindings`; the scans were not to be touched); the line of each publish warning (`lineOfId` in
   `editor-publish/content.ts`). Each needs one table made before the loop.
   The areas and routes of each map in the build were a third; fixed. Take it out of the list when done.

## The scans that failed in the "before" run

18 of 76 failed. None failed over a hidden name, and the new scan code silenced none of them.

- **13, "nothing to check" (exit 20):** the scans of `dist` and `public/atlas`. The test config had no `pagesCampaign`
  then, so the publish also wanted the old single site, which this world doesn't have. The config has one now.
- **5, the campaign scan of each store (exit 25):** `validateAsset.ts: referenced, but not a file in the store`. The
  warning for a map picture over 5 MB said "Raise … in scripts/atlas/validateAsset.ts", and that warning was in the
  build report players got. The scan read `atlas/validateAsset.ts` as a file of the store. So the scan was right that
  something was there that shouldn't be. The cause is gone twice: the text is different, and since R-85 players get no
  build report.

The proof: the stores of the "before" run were kept. The scan as it is without this branch and the scan with it
both read all five again. Both fail on all five, with the same line. On copies of two stores with 420 hidden names
planted in 14 ways (escapes, entities, percent signs, tags and soft hyphens inside, in keys, too many letters, one
too few) both give the same lines: 293 and 316 findings. The scan for hidden names also gives the same.

## The short cuts against the plain way

`src/test/scan-fast-way.test.ts` runs the scans beside `src/test/helpers/plainScan.ts`: a slow copy that decodes
everything, lists every text as often as it is there, and searches the whole text for each name without looking at
its words first. Both must find the same.

- Every pair of ASCII characters, every four parts of an escape, every character of the basic plane and a sample of
  the rest: decoded the same.
- 4,000 hostile texts and 2,500 JSON files, seeded: names with accents, `ß`, `ſ`, sigma, `İ`, quotes, slashes,
  emoji; escaped in 14 ways, wrapped up to several times, split by tags and invisible characters, broken escapes,
  repeated, cut in two, as keys and in JSON inside JSON. The test counts that enough of them hold a name, and that
  enough are found by one way only.
- Every letter with each of its other cases.

`FAST_WAY_TIMES=12` was run once as well (48,000 texts and 30,000 files): the same findings.

To see that the test notices a fault, 18 were put in by hand, one at a time: no `%` in what needs decoding, keys left
out, three rounds instead of four, words in lower case only, and so on. 17 fail. The last (words without digits) only
makes the first look at the words less strict, so it can lose nothing.

## Can the five site builds share work? Not simply, so they don't

The five sites have the same scripts and styles, byte for byte. Only `index.html`, the manifest, `sw.js` and `atlas/`
differ. Still, each campaign keeps its own build:

- The service worker lists a fingerprint of `index.html` and of the manifest, so it must be made again for each
  campaign. The PWA plugin only does that inside a build. We would have to repeat its work, the campaign's name in the
  page and the clean-up of files in a second place, and a mistake there gives players an old site that doesn't update.
- Copying the first campaign's finished site and changing it is simple, but then every other site starts out with that
  campaign's content. The scan would catch what stays behind; it should be the second lock, not the first.
- It would save a minute or so of five, on an atlas far bigger than the real one.

If it is ever needed: build the app once without any `atlas/`, and make the page, the manifest and the service worker
from that for each campaign.

## Provisional calls

- The limits are set with room above what was measured, for a slower computer or phone. They are for people to
  compare with, not for a test.
- The test lists the known growing searches instead of fixing the one in the scan and the line lookup.
- The shape maths (`polygon.ts`) is left out of the one-place rule: how many shapes meet is chance in a small world.

- The slow copy in the test repeats the scan's rules on purpose. Who changes what a scan must find changes both.
- The test of the big picture's file name in the build report is gone: there is no such report for players since R-85,
  whose own tests check that.

## Known limits

- The browser wasn't used for part 1: nothing in it can be seen but the words of one warning in the log.
- The measurements are of one computer that did other work too.
- No real phone, and no real network. The slowed browser does not show the memory that big pictures take on a phone.
- The limits are not checked by any test. Only the counting test runs by itself.
- "Preview as players" and the Publish screen's check were not timed on their own.

## Merge with phase6-all (9b52fccf, 2026-12-24)

No conflict. It brought the faster tests (R-86). Kept with them: this branch's two slow test files are in the list in
`scripts/dev/testWeights.ts`, so the shards stay even.

## Still to do

- Read once more at that merge by another agent than the builder: one comment stood above the wrong function, nothing
  else was wrong. The independent review for the PR is still to come.
- All tests together, once every branch of the round is merged. The publish tests of the editor were not run on their
  own after the merge.
- Tickets for the three things under "Found, not fixed".
