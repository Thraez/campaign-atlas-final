# Audit of the test suite, 2026-12-24

Read only. **M** = measured (the log of the full run, or single files run here with 2 workers while other agents worked). **E** = estimated. The log is from worktree `cutover`; the code read is in `notes`. "Work" is seconds added over all workers. Four seconds of work are about one second of waiting with 4 workers.

## 1. Where the time goes

546 files, 7,322 tests (20 skipped), four shards of 136, 141, 116 and 128 s: 521 s (M). Work: 1,905 s (M).

| Part                      | Work, s | Share |
| ------------------------- | ------- | ----- |
| Tests                     | 865     | 45%   |
| Loading modules (collect) | 595     | 31%   |
| jsdom (environment)       | 255     | 13%   |
| Preparing workers         | 117     | 6%    |
| Setup file                | 73      | 4%    |

Transforming source (47 s) is part of loading. Starting each process, about 0.25 s a file (M on single files), comes on top.

The times fit **4 workers**, not the 6 the config gives on this computer (E: 1,905 / 4, plus starting, matches each shard). R-86 measured 320 s on a quiet computer. The shards are well balanced.

| Kind                      | Files | Tests | Test s (M) | Loading s (E, about 18% low) |
| ------------------------- | ----- | ----- | ---------- | ---------------------------- |
| Pure logic, small files   | 239   | 3,812 | 194        | 221                          |
| Loads the real build      | 79    | 1,302 | 247        | 198                          |
| Screen in jsdom (`.tsx`)  | 174   | 1,558 | 178        | 452                          |
| `.ts` that asks for jsdom | 45    | 434   | 8          | 111                          |
| Starts git                | 7     | 153   | 216        | 18                           |
| Starts other processes    | 2     | 63    | 23         | 5                            |

A script assigned the kinds; a few files may be misplaced. A pure test costs about 0.05 s, a screen test 0.1 s plus 2.6 s per file, a git test 1.4 s. 255 files have under 0.1 s of tests: nearly all loading.

**The 25 slowest files hold 532 of the 865 s, the first 10 hold 356 s (M).**

| s    | File                       | Why                                                                              |
| ---- | -------------------------- | -------------------------------------------------------------------------------- |
| 90.8 | editor-publish-attacks     | over 750 git processes for 25 tests (M, traced); 55-60 s alone                   |
| 48.3 | editor-publish             | git, and whole publish checks                                                    |
| 46.2 | editor-preview             | builds the real app and runs its scans                                           |
| 37.2 | vault-names-on-github      | Sync, strict build and a git copy per test; about 90 git calls, so mostly builds |
| 26.5 | scan-fast-way              | thousands of random texts; one test on every letter is 10.2                      |
| 22.6 | editor-notes               | whole editor, finding by role                                                    |
| 22.4 | migrateV2                  | builds v1 and v2 to compare; processes                                           |
| 22.1 | sync-v2-notes              | Sync and builds, about 1 s a test                                                |
| 20.8 | editor-import-routes       | a server and Sync per test                                                       |
| 19.7 | runPublishPush.integration | git; old Publish                                                                 |
| 17.9 | campaign-stores            | many small builds                                                                |
| 17.4 | holds-at-size              | an atlas built at two sizes, counting work                                       |
| 14.5 | editor-page                | whole editor                                                                     |
| 12.4 | hidden-link-names          | a build per case                                                                 |
| 12.3 | build-v2                   | builds                                                                           |
| 12.2 | editor-import-attacks      | server and Sync                                                                  |
| 11.3 | sync-v2-cli                | starts the script                                                                |
| 11.1 | hidden-markers             | a build per hidden field                                                         |
| 10.2 | AtlasViewer.v2             | whole viewer, 57 tests                                                           |
| 10.1 | scans-v2                   | scans on a built project                                                         |
| 9.7  | derived-secret-scan        | one test on every letter is 9.1                                                  |
| 9.5  | vault-names                | Sync and builds                                                                  |
| 9.5  | publish-push-v2            | git                                                                              |
| 9.1  | private-hosting/deploy     | builds, folders in use, retries                                                  |
| 9.1  | editor-note-secrets        | whole editor, real encryption                                                    |

Reasons come from names, imports and partial reading, unless marked M.

## 2. What dominates loading

**`isomorphic-dompurify`, the sanitizer.** In Node it starts a second jsdom when imported: 1.45 s (M), against 0.08 for sharp and 0.02 for js-yaml. `sanitizeHtml.ts` is imported by `markdownCore.ts`, which nearly the whole content model imports. So 146 Node-project files pay for it. R-86 fixed this for `.tsx` files only.

Loading it at first use instead (a trial setting outside the repo), M:

| File                 | Loading before | After | Tests                      |
| -------------------- | -------------- | ----- | -------------------------- |
| dmMarkup             | 1.4-1.5 s      | 0.36  | same                       |
| editor-store         | 2.0            | 0.9   | same                       |
| build-import-changes | 2.0            | 0.9   | same                       |
| build-v2             | 3.0            | 1.9   | +0.9: it needs it, no gain |

In a sample of 13 of the 146 files, 7 never used it and saved 1.0-1.2 s each. So about 80 files gain, some 85 s of work, **about 20 s of waiting** (E; the sample is small).

Not the cause:

- **The editor page** pulls in 333 modules. The first load takes 4.6 s, later ones in the same shard 0.5 s (M).
- **jsdom given to files that don't need it.** I tried 13 suspects in Node. Only 4 passed whole, 3 of them old-editor tests. The others fail, mostly because Leaflet needs a window. Gain: about 6 s of work.
- **The setup file** already skips the DOM part in Node (0.03 s).

## 3. Tests that give little

**Old editor** (R-70's script, run again):

| Group                                           | Files | Tests | Test s | Work with loading (E) |
| ----------------------------------------------- | ----- | ----- | ------ | --------------------- |
| Go whole with the page                          | 72    | 458   | 18     | 150                   |
| Touch both, read by hand                        | 73    | 780   | 34     | up to 190             |
| v1 path: migrateV2, compareOutputs, old Publish | 3     |       | 47     | 50                    |

Warning: the script lists `player-import-graph` under "whole". It is a safety test. Point it at the new editor, as R-70 says; don't delete it. The figures above still include it.

**Others**

| Test                                                                                                         | Problem                                                                         | Do                                                                     |
| ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| CharacterSecretsPage, "heading is never wider"                                                               | matches the source text of the page                                             | drop, or check in a browser                                            |
| `index.css` read as text: MapNoticeDock, frames-and-pictures, EntityPanel, regionHover, EditorMenu.guardrail | repeat rules; can pass while the look is wrong                                  | keep those that name a past fault, drop those that only repeat a value |
| pinLayer.bench                                                                                               | always skipped, still loaded                                                    | move out of the suite                                                  |
| player-body-snapshot                                                                                         | snapshot of the real `content/`; its own header says it was made for one change | see the next table                                                     |

About 16 files check class names, mostly in one or two lines: no time to win. I found no test that can't fail, but only by searching for files with few or no checks. The one hit, `entity-noloss-invariant`, does fail through its waits.

**Safety tests that overlap. Not waste: none should go without proof that another fails in its place.**

| Tests                                                                   | Shared                               | What each holds alone                                                                                                 |
| ----------------------------------------------------------------------- | ------------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| derived-secret-scan and scan-fast-way, "every letter" (9.1 and 10.2 s)  | a name is found in any letter case   | the first demands the name _is_ found; the second demands the same answer as a slow plain search, over all of Unicode |
| hidden-markers, build-v2, campaign-stores                               | hidden things stay out of a v2 build | every schema field; strict refusals; two campaigns apart and where files are written                                  |
| vault-names, hidden-link-names, vault-names-on-github                   | names of hidden notes                | the local list; every way to write a link; a build from git alone                                                     |
| atlas-player-trust-gate, safety-fortress, sentinel-scan, artifact-shape | v1 build without DM text             | control that the DM build does leak; exit codes; the command itself; the shape rules                                  |
| four "copy of the players' keys" cases in editor-publish-attacks (24 s) | keys are never sent                  | one file already followed by git; three spellings                                                                     |
| player-body-snapshot                                                    | link redaction                       | catches any unplanned change in what players read                                                                     |

## 4. Fragile tests

- **Speed limits:** dmMarkup (each text under 400 ms, 8 cases) and closeEntries (under 2.5 s). Both can fail on a busy computer. `holds-at-size` counts work instead: the right model.
- **Fixed waits:** editor-page 500 ms, soundscape-per-map 400, AtlasViewer.v2 300, editor-preview 300, view-zoom-ceiling 80 (Leaflet itself waits 40), world-yaml-conflict-recovers 50, atlas-save-plugin 25. Before a "nothing happened" check they pass too easily when slow; elsewhere they can fail.
- **Clock:** mostly for file ages only.
- **Ports:** servers ask for a free port. No fixed port found.
- **Real content:** player-body-snapshot, build-full-world-yaml, worldSchema, atlas-tree, loadAtlasModel. Some skip themselves once `content/` is v2, so cover can lapse unseen. About 98 files name the test world or the config files.
- **Never run here:** several checks that a _link_ can't lead out of a folder are skipped on this Windows computer.

## 5. The way of working

| Step                                  | What slips through                                                                                                                                                      | Cheapest guard                                                                  |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Joining branches                      | Only a `pre-commit` hook is installed, and git doesn't run that for a merge without conflicts. **Not even types are checked.**                                          | a `pre-merge-commit` hook with types and the safety set                         |
| Quick commit, "ran the related tests" | Nothing checks it. The one red test of this run is that: R-90's commit renamed a button, edited `EntityPanel.test.tsx` and left its last test red. That file takes 5 s. | the quick hook runs test files that are themselves changed                      |
| `test:changed`                        | follows imports only; misses tests that read CSS, content, config or scripts from disk                                                                                  | the safety set                                                                  |
| All tests once per round              | finds the fault late, among several branches                                                                                                                            | the safety set at each join                                                     |
| Failed files again alone              | hides faults of order or load                                                                                                                                           | write down each test that is red together and green alone; twice means a ticket |
| Gate before main                      | sound; it also builds and scans                                                                                                                                         | keep                                                                            |

**A fast safety set is possible.** 38 files, 1,443 tests, 121 s of tests plus about 80 s of loading. A simulation gives 34 s with 6 workers and 51 s with 4, plus about 10 s for start and first loading: **under a minute with 6, about a minute with 4** (E; I didn't run the set).

- **Build:** build-v2, hidden-markers, campaign-stores, hidden-link-names, vault-names, campaign-fog, note-secrets-v2, player-build-report-leak, atlas-player-trust-gate, frontmatter-fail-closed
- **Scans:** scans-v2, scanRegistry, scansStamp, sentinel-scan, artifact-shape, campaign-isolation-scan, check-fog-safety, check-player-secrets, playerFiles, publishPlan
- **Fog and secrets:** redactBuild, redactFogMap, fog-conceals, secrets-fortress
- **Text:** dmMarkup, callout-secrecy, projectEntityForPlayer-token-redaction, atlas-sanitize-html, sanitize-in-page, visibility-single-source
- **Edges:** sync-secrecy-invariant, hosting-guard, editor-upload-metadata, atlas-dev-routes, atlas-dev-request-guard, atlas-dm-tools-gate, player-import-graph, safety-ci-and-docs

If it runs over, take out hidden-link-names and artifact-shape first (19 s of tests). It leaves out Publish with git, vault-names-on-github and the letter tests. A change to Publish or `secretSearch` must run those by hand. Take dmMarkup's speed limit out first (false reds).

## 6. What to change, in order

Seconds are waiting time per full run with 4 workers, all E.

| #   | Change                                                                                               | Saves                              | Risk                                                                  | Size    |
| --- | ---------------------------------------------------------------------------------------------------- | ---------------------------------- | --------------------------------------------------------------------- | ------- |
| 1   | Safety set and types in a `pre-merge-commit` hook                                                    | costs about 1 min per join         | low                                                                   | S       |
| 2   | Quick hook runs the changed test files                                                               | costs seconds                      | low                                                                   | S       |
| 3   | Load the sanitizer at first use, in the Node test project only; its own tests keep the direct import | about 20                           | low: same library, but prove a broken sanitizer still turns tests red | S       |
| 4   | Full run with 6 workers and no other agents testing                                                  | up to 170                          | memory, 15 GB                                                         | none    |
| 5   | R-70 step 1: old editor's tests                                                                      | 37, up to 47 more from mixed files | medium: keep player-import-graph                                      | in R-70 |
| 6   | R-70 steps 2 and 3: old Publish and the migration                                                    | about 12                           | medium, after the switch                                              | in R-70 |
| 7   | Replace the two speed limits by counted work; waits by conditions                                    | 0, fewer false reds                | low                                                                   | S       |
| 8   | scan-fast-way: fewer random texts each run, ten times as many in the gate                            | about 3                            | low to medium                                                         | S       |
| 9   | One push for the key copies, each named when it fails                                                | about 4                            | medium: safety test, prove each still fails                           | S       |
| 10  | Share processes between pure tests (R-86: 166 files from 48 to 18 s, but Vitest ended with an error) | unknown                            | high                                                                  | L       |

Not worth doing: another number of shards, hunting jsdom, splitting the editor page. The savings don't simply add up: with 6 workers the others are worth a third less.
