# R-92 Every safety check also on v2, before the old editor goes

Status: done (merged 2026-12-25)
Blocked by: none (R-70, section 7, is the plan)
Size: S
Branch: `phase6-v2-cover`
Model: Sonnet

R-76, R-81, R-85 and R-88 had already moved most of the safety checks to v2. This ticket went through the
old tests in section 7 of R-70 again, case by case, and added what only an old test still held. No old test
was deleted or changed. Nothing of the old editor and no product code was changed: v2 refused or left out
every case that was tried.

## Added

All in `src/test/v2/`, on the small project of `scanProject.ts`.

| File       | Test                                                                             | It was only held by               |
| ---------- | -------------------------------------------------------------------------------- | --------------------------------- |
| `build-v2` | two sound areas with one id: exit 22, and otherwise neither ships                | `publish-check-build-parity`      |
| `build-v2` | fog between two lit strips hides the pin, area, route and sounds that span it    | `publish-check-build-parity`      |
| `build-v2` | a fog shape the campaign file gives wrongly is an error (11 ways)                | `fog-conceals`                    |
| `build-v2` | a fog edge softer than the build can blur fails the build and writes nothing     | `fog-conceals`                    |
| `scans-v2` | the derived-secrets scan stops on a note whose head can't be read                | `frontmatter-fail-closed`         |
| `scans-v2` | a hidden note titled Readme is guarded; the folder's own README is not           | `derived-secret-scan` (v1 folder) |
| `scans-v2` | the fog scan reads a redacted picture at its own size (half and double)          | `check-fog-safety` (v1 fog file)  |
| `scans-v2` | the fog scan at the map's border: on a lit edge passes, off the map is a finding | `check-fog-safety` (v1 fog file)  |

| `scans-v2` | the derived-secrets scan with the must-not-ship file: a missing or broken file is exit 1; another campaign's id in a campaign field or as a key, and a hidden picture's path in a link, a tag or a longer path, are exit 12 | `derived-secret-scan` (hand-made files) |

Each was seen to fail with its guard broken for a moment, then the code was put back. Two needed two guards
broken at once: a shared sound id is stopped both by the id rule and by the resolver, and a pin or area off
the map is stopped by more than one rule.

## Marked "first" in R-70

| Old test                                   | What it holds                                           | v2 test that holds it now                                                                                                      |
| ------------------------------------------ | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `publish-check-build-parity`, strict half  | the strict build fails or leaves out 11 bad vaults      | `build-v2`, `hidden-markers`, `build-worlds-tree`, `resolveCampaign`; shared sound id and the fog gap: new                     |
| `atlas-save-plugin`, metadata              | no EXIF or XMP, turned, broken, GIF, too large          | `editor-upload-metadata`                                                                                                       |
| `jpg-map-metadata-guard`, `map-import-zip` | an upload is refused when metadata survives             | `editor-upload-metadata`, `editor-v2-routes` ("map images")                                                                    |
| `vault-image-copy`                         | metadata off, no way out, no overwrite, vault unchanged | `editor-vault-picture-copy`; a refused embed is taken out: `sync-module`; a new note is `dm` or less: `sync-secrecy-invariant` |

## To port before step 3

| Old test                          | What it holds                                        | v2 test that holds it now                                                                                                         |
| --------------------------------- | ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `artifact-shape`                  | no DM field or DM block in what ships                | `scans-v2` ("check-artifact-shape"), `hidden-markers`                                                                             |
| `atlas-audio-build-order`         | only the players' sounds, under hashed names         | `campaign-stores`; `build-v2` (the DM's build has its own folder)                                                                 |
| `atlas-build`                     | hidden notes, DM text and left-out folders stay home | `build-v2`, `hidden-markers`, `campaign-note-images`                                                                              |
| `atlas-region-route-strict`       | exit 6 and 7                                         | `build-v2` ("a strict build refuses"), `hidden-markers`                                                                           |
| `build-atlas-programmatic`        | the build returns its exit code                      | `build-v2`                                                                                                                        |
| `build-failure-writes-nothing`    | a failed build writes nothing                        | `build-v2` ("a build that fails writes nothing")                                                                                  |
| `check-fog-safety`                | fog scan: exits 13 to 17, 21, 26, 27                 | `scans-v2`, `campaign-fog`; picture size and map border: new                                                                      |
| `check-player-secrets`            | no open secret ships                                 | `scans-v2` ("a v2 note's locked secrets")                                                                                         |
| `derived-secret-scan`             | hidden names are found in what ships                 | `scans-v2`, `scan-fast-way`, `vault-names`; Readme and must-not-ship file: new. Only its v1-vault blocks may go, see Known limits |
| `fog-conceals`                    | a bad fog shape stops the build; a fog shape hides   | `build-v2` ("a fog shape drawn inside a lit area"), `fog-shape-area`; bad shapes and soft edge: new                               |
| `frontmatter-fail-closed`         | an unreadable head stops the build and the scan      | `build-v2`; the scan: new                                                                                                         |
| `note-reading-parity`             | build, scan and Sync agree on who sees a note        | `build-v2` ("which notes are hidden"), `sync-secrecy-invariant`, `import-staging-state` (broken heads)                            |
| `player-build-resolver-redaction` | the words of a hidden link never ship                | `build-v2`, `hidden-markers`                                                                                                      |
| `player-frontmatter-scrub`        | no meta tags or doubled aliases                      | `build-v2` ("nothing the DM wrote for himself")                                                                                   |
| `playerFiles`                     | only allowed files in the site                       | `scans-v2` ("the files of a built v2 site")                                                                                       |
| `preview-matches-build`           | the preview hides what the build hides               | `editor-preview` (the preview is the real build and its scans)                                                                    |
| `redactBuild`                     | the fog is painted in, the original stays home       | `campaign-fog`, `build-v2`, `campaign-stores` (stores are replaced whole)                                                         |
| `rumor-semantics`                 | a rumor ships; an open `:::dm` fails                 | `build-v2`                                                                                                                        |
| `runPublishPush.integration`      | only the content is sent, from the right branch      | `editor-publish`, `editor-publish-attacks`, `publish-push-v2`                                                                     |
| `secrets-fortress`                | a locked secret's text is in no file                 | `scans-v2`                                                                                                                        |
| `timeline-date-label`             | the shown date, no raw date                          | `build-v2` ("its date as it is shown")                                                                                            |
| `xref-name-variants`              | every spelling of a secret link is taken out         | `build-v2` (twelve ways), `campaign-stores` (by file name), `hidden-link-names`                                                   |

## Build lock and refusals

| Old cover                  | v2 test                                                                                   |
| -------------------------- | ----------------------------------------------------------------------------------------- |
| `build-lock-until-settled` | `editor-build-lock` (the new editor's builds have no time limit: the lock holds a day on) |
| Exit 3, 5, 6, 7            | `build-v2` ("a strict build refuses what would point players at a hidden note")           |

## Provisional calls

1. No port of the checks that keep nothing secret, such as "a missing picture is exit 4", "a web picture only
   warns" or credits passing through. They are not safety checks.
2. The new tests are in the two existing v2 files, so they share the built project.
3. The must-not-ship tests on v2 cover each rule once. The old tests on hand-made files keep the finer cases.

## Known limits

- The tests of a scan on hand-made files (`check-fog-safety`, `derived-secret-scan`, `check-player-secrets`,
  `playerFiles`, `artifact-shape`) stay as they are. Do not delete them at step 3.
- `derived-secret-scan`: only the blocks that read the v1 vault may go at step 3: "deriveSecretsFromVault" and
  "derived secrets match what the build ships". The blocks "scanArtifactForSecrets", "must-not-ship file (R-17)",
  "the word check before each name's pattern (R-68)" and "foreignCampaignRefs (R-17)" must stay or be ported.
  `scans-v2` has the main must-not-ship rules, not each case. The first two of these blocks take a v1 config
  as input, so they need a v2 one.
- `check-fog-safety` writes v1 world files to read the fog from. At step 3 give it v2 files. A case may go only
  when a v2 test is seen to hold it.
- A campaign file takes any soft edge of 0 or more. One over 2000 is refused only by the build. Nothing leaks.
- Only the new tests were run, not the old ones named in the tables and not the whole suite.
- There is no screen in this ticket, so nothing was tried in a browser.

## Done / next

Done: all of the above. After review: the must-not-ship tests on v2, and the wrong advice that
`derived-secret-scan` could go is taken out. `phase6-all` up to R-89 and R-90 is merged in, without conflicts.
Next: nothing here. R-70 can start. The whole suite runs once for several branches together.
