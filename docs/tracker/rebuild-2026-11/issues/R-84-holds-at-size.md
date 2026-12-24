# R-84: the atlas holds at size

Status: in progress. The build and the scans (part 1) are done and wait for review; the phone, the editor and
the limits (part 2) are open.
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

- The slow copy in the test repeats the scan's rules on purpose. Who changes what a scan must find changes both.
- The test of the big picture's file name in the build report is gone: there is no such report for players since R-85,
  whose own tests check that.

## Known limits

- The browser wasn't used for part 1: nothing in it can be seen but the words of one warning in the log.
- The measurements are of one computer that did other work too.

## Still to do (part 2)

1. First load and search on a phone slowed four times; the size of the first load.
2. The editor: opening, typing in Notes, moving a pin, undo, save. The first screens looked good.
3. Limits for each, in this ticket.
4. The small version as a normal test that checks work grows in step with size.
5. Review, of both parts.
