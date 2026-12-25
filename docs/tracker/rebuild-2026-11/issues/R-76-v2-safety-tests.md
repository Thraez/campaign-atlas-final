# R-76 The safety tests on v2 content

Status: done (merged 2026-12-25)
Blocked by: R-70 (its section 7 is the plan)
Size: L
Branch: `phase6-safetytests`
Model: Opus

When the old editor goes (R-70, step 1), and later the v1 build (step 3), no safety test may go with them.
This adds what was missing on v2 while the old tests are still there to compare with. No old test was removed
or made weaker. No product code was changed: v2 lacked none of these protections.

## Where things are

| File in `src/test/`                                                 | What it guards                                                                                                                                                                 |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `v2/scanProject.ts`                                                 | One small invented project for the three files below: a world, a map, two campaigns, one hidden note per reason                                                                |
| `v2/build-v2.test.ts`                                               | What the player build refuses or leaves out; a failed build writes nothing; what a note ships; which notes are hidden; fog shapes                                              |
| `v2/scans-v2.test.ts`                                               | Each publish scan on real v2 output: clean as built, its own exit code for each planted fault                                                                                  |
| `v2/publish-push-v2.test.ts`                                        | Commit and push from a repository in an odd state                                                                                                                              |
| `editor/editor-upload-metadata.test.ts`                             | An uploaded picture has no metadata and loses nothing, or is refused                                                                                                           |
| `editor/editor-vault-picture-copy.test.ts`                          | A picture Sync copies: no metadata, no way out of the vault, nothing overwritten, the vault unchanged                                                                          |
| `editor/editor-build-lock.test.ts`                                  | A build keeps every write out until its process has ended                                                                                                                      |
| `build/player-import-graph.test.ts`, `atlas-dm-tools-gate.test.tsx` | Now for both editor pages                                                                                                                                                      |
| `canvas/atlas-canvas.test.tsx`, `build/campaign-fog.test.ts`        | On every map of the tree: pins, areas and routes are where `world.yaml` has them, a click opens the right note, and fog is baked into that map's own picture (R-79, `world-8`) |
| `build/two-scales.test.ts`                                          | Distance and travel time on two maps with different scales (R-79, `story-two-scale-test`)                                                                                      |

## Before step 1 (R-70, section 7)

| Old test                                                                   | What covers it on v2                                                                                                                                            |
| -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `publish-check-build-parity`, the strict build half                        | `build-v2`, "a strict build refuses"; two sounds with one id: `build-worlds-tree`; a sound with no id, no name or under 3 points: `schemaV2`, `resolveCampaign` |
| `atlas-save-plugin`: metadata in WebP, turned, broken, GIF, too large      | `editor-upload-metadata`                                                                                                                                        |
| `jpg-map-metadata-guard`, `map-import-zip`: refused when metadata survives | `editor-upload-metadata`, "whose metadata survived the strip"                                                                                                   |
| `vault-image-copy`                                                         | `editor-vault-picture-copy`                                                                                                                                     |
| `build-lock-until-settled`                                                 | `editor-build-lock`. The new editor's builds have no time limit, so the test is: a day later the lock still holds                                               |
| `atlas-dm-tools-gate`, `player-import-graph`                               | The same files, also on `EditorPage`                                                                                                                            |

The import graph test also fails when a page or a folder on the editor-only list is gone, so it can't pass by
looking for an old name. Step 1 must take the old page out of both tests.

## Before step 3: the tests that use only v1 content

| Old test                          | What covers it on v2                                                                                                                                                                          |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `artifact-shape`                  | `scans-v2`, "check-artifact-shape". Its tests on hand-made JSON can stay                                                                                                                      |
| `atlas-audio-build-order`         | `campaign-stores` (hashed names, exactly the files the atlas names, stores replaced whole); `build-v2`, "the DM's build goes to its own folder"                                               |
| `atlas-build`                     | `build-v2` (exit 3, one id twice, a picture that isn't there, a code fence, folders left out, DM text, plain text for a link to nothing); `campaign-note-images` (a note's pictures, credits) |
| `atlas-region-route-strict`       | `build-v2`, exit 6 and 7; maps in maps: `build-worlds-tree`, `resolveCampaign`                                                                                                                |
| `build-atlas-programmatic`        | `build-v2` runs `runBuild` and `buildAtlas` and checks codes and the search text. A world must have a name in v2 (`schemaV2`)                                                                 |
| `build-failure-writes-nothing`    | `build-v2`, "a build that fails writes nothing", for the players' and the DM's build                                                                                                          |
| `check-fog-safety`                | `scans-v2`, for a store and a built site; `campaign-fog`                                                                                                                                      |
| `check-player-secrets`            | `scans-v2`. Its tests on hand-made JSON can stay                                                                                                                                              |
| `derived-secret-scan`             | `scans-v2`, one name per reason a note is hidden. Its tests on hand-made JSON can stay                                                                                                        |
| `fog-conceals`                    | `build-v2`, "a fog shape drawn inside a lit area", a broken corner, fog given twice                                                                                                           |
| `frontmatter-fail-closed`         | `build-v2`, "a note whose frontmatter can't be read, in any folder"                                                                                                                           |
| `note-reading-parity`             | `build-v2`, "which notes are hidden": the player build, the DM's build, the scan and Sync agree                                                                                               |
| `player-build-resolver-redaction` | `build-v2`: the words of a link never ship, and a dropped area, route or tie isn't named in what ships, the players' report included                                                          |
| `player-frontmatter-scrub`        | `build-v2`, "nothing the DM wrote for himself"                                                                                                                                                |
| `playerFiles`                     | `scans-v2`, "the files of a built v2 site". Its tests on hand-made folders can stay                                                                                                           |
| `preview-matches-build`           | Not needed: the new preview is the real build and its scans (`editor-preview`)                                                                                                                |
| `redactBuild`                     | `campaign-fog`; `build-v2`, a picture in tiles or from the web under fog. An old fog picture can't be left behind: stores are replaced whole (`campaign-stores`)                              |
| `rumor-semantics`                 | `build-v2`, "a rumor ships whole", a rumored note's links, ties and areas, an open `:::dm`                                                                                                    |
| `runPublishPush.integration`      | `editor-publish` and `publish-push-v2`                                                                                                                                                        |
| `secrets-fortress`                | `scans-v2`, "a v2 note's locked secrets"                                                                                                                                                      |
| `timeline-date-label`             | `build-v2`, "its date as it is shown"                                                                                                                                                         |
| `xref-name-variants`              | `build-v2`, twelve ways to write a link; by file name: `campaign-stores`                                                                                                                      |

## The build's refusals

| Exit | On v2                                                                                                                                                                |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 3    | An unknown visibility. Without `--strict` the note is left out                                                                                                       |
| 5    | A tie to a hidden note. Without `--strict` the tie is left out, the note stays                                                                                       |
| 6    | An area linked to a hidden note. Without `--strict` the area is left out                                                                                             |
| 7    | A route by way of a hidden or missing note. Without `--strict` the route is left out                                                                                 |
| 8    | v1 only since R-79: a link to a hidden note warns. `build-v2` checks that a strict build passes, that the DM's report names each link, and that its words never ship |

## Provisional calls

1. One test per rule, not a line-by-line port. The old test names are in the tables so a later reader can check.
2. Tests of a scan on hand-made JSON have no v1 in them and stay after step 3. Only their v1 fixtures go.
3. The speeds for the two scales are written into a copy of the test world, not into `content-next/` itself.

## Known limits

- The gaps `safety-vault-dm-link-name` and `notes-hidden-file-name-leak` (R-79) are real and not covered here. A
  link to a note the atlas doesn't have ships its words as plain text, and `build-v2` says so. Whoever closes
  those gaps adds the test for names from the skipped vault folders.
- `world-7` (R-79) waits for R-70, step 4, where it is now written down.
- One test, a vault picture that is itself a link, is skipped on a Windows account that may not make file links. It
  was not seen to run here. Pictures through a linked folder are tested everywhere.
- Nothing here was looked at in a browser: these are tests of the build, the scans and the dev server.

## Checked

Every guard named above was broken in a copy or in memory, never in the worktree, and the test for it went red
(2026-12-23 and 24). What never went red are the tests that say what must still work, such as "passes what the
build made". Two guards have a second or third one behind them, so all had to be broken at once: a note's
frontmatter that can't be read (three places) and a map picture that isn't there (two).

Run on Windows: these files, with `phase6-all` at 35ad8ee3 merged in. The full suite and `npm run gate` were not
run.
