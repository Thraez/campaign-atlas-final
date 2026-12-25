# R-86 The test suite in about 3 minutes, with every safety check

Status: done (merged 2026-12-25)
Blocked by: none
Size: M
Branch: `phase6-fast-tests`
Model: Opus

The whole suite (`npm run test:ci`, four shards) took 5 min 39 s on 2026-12-24 (one test failed in
that run). Twelve files took most of the test time. The goal is about 3 minutes.

**The whole suite, run once on everything merged (2026-12-24, eb98bd4a): 5 min 20 s**, four shards of 76 to
83 s one after another, on a quiet computer. The goal of 3 minutes is not reached. Meanwhile the suite had grown to
some 7,240 tests. The component tests pass with the remembered styles and the sanitizer's browser entry. In each
shard, loading the files costs almost as much as the tests: that is where the next gain is.

## What was slow, and what was done

- **Git repositories** (`editor-publish-attacks`, `editor-publish`). Each test made a repository and
  its remote with a dozen git processes. A test file now makes one and each test gets its own copy
  (`src/test/helpers/publishedRepo.ts`). Git's own clean-up is off in these copies.
- **Finding buttons by name** (`editor-notes`, `editor-page`, `editor-note-secrets`, and every other
  component test). More than half of the time went to jsdom matching its 120 default style rules
  against each element and all elements around it, again and again. The matches are now remembered
  until the page changes (`src/test/helpers/styleMemo.ts`, on for all component tests). The answers
  are the same: `src/test/style-memo.test.tsx` compares them after each kind of change.
- **A second jsdom** in each component test that shows a note, only for the sanitizer. These tests now
  use the sanitizer's browser entry, the one players get (`vitest.config.ts`). The sanitizer's own
  tests still run on its Node entry, as the build does. `src/test/sanitize-in-page.test.tsx` checks
  that it really works in a component test: without a page it lets everything through silently.
- **Starting scripts** (`asset-audit`, `sentinel-scan`, `sync-v2-cli`). Most cases call the script's
  function (`src/test/helpers/inProcess.ts`). Each script keeps two real processes, one with exit code
  0 and one with a failing code.
- **One atlas per case** (`editor-import-attacks`). Cases that differ by one line are now notes in one
  vault, each still read, written and checked by itself.
- `campaign-stores` already shared its one big build. A test that changes that build now fails.
- `editor-preview` is unchanged: it is the one test of the real build, app and scans together.

## Shards and time limits

`scripts/dev/testWeights.ts` holds the rough seconds of each slow file. The shards get about the same
seconds each (vitest deals by a hash of the name), and the slow files start first. At the end of a run
it names each file that took over 30 s, or over twice its listed time. It never fails a run, because
a busy computer is easily twice as slow.

## Times

Rough: seconds of the tests alone, without start and imports, each file by itself. Two other agents
worked on the same computer, which was up to twice as slow in the "after" runs as in the "before" run
(`campaign-stores`, whose tests are the same, went from 9 to between 12 and 16).

| File                     | Tests  | Before | Per test | After      | Per test (best) |
| ------------------------ | ------ | ------ | -------- | ---------- | --------------- |
| `editor-publish-attacks` | 18     | 73.2   | 4.1      | 33, 37, 42 | 1.8             |
| `editor-publish`         | 50, 48 | 67.1   | 1.3      | 33, 34, 36 | 0.7             |
| `editor-preview`         | 6      | 39.8   | 6.6      | 33         | 5.6 (unchanged) |
| `editor-notes`           | 13     | 40.7   | 3.1      | 17, 17     | 1.3             |
| `editor-page`            | 25     | 23.7   | 0.9      | 9, 13      | 0.4             |
| `editor-note-secrets`    | 5      | 19.0   | 3.8      | 5, 8       | 1.1             |
| `editor-import-attacks`  | 44, 24 | 12.8   | 0.3      | 11, 8      | 0.3             |
| `migrateV2`              | 57, 56 | 16.3   | 0.3      | 25, 20, 18 | 0.3             |
| `asset-audit`            | 43     | 13.5   | 0.3      | 6, 5       | 0.1             |
| `sync-v2-cli`            | 9, 10  | 10.6   | 1.2      | 11, 10, 11 | 1.0             |
| `campaign-stores`        | 63     | 9.0    | 0.1      | 12, 12, 16 | 0.2 (unchanged) |
| `sentinel-scan`          | 7      | 8.1    | 1.2      | 3.9, 4, 5  | 0.6             |

`migrateV2` and `sync-v2-cli` show no gain in seconds: they lost one test of about 2 s and two
processes of about 2 s, and the slower computer ate that.

## Tests cut or merged

| Test                                                                                                                   | Now covered by                                                                                                                                        |
| ---------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `editor-publish`: "refuses when the branch carries something that isn't content, even if taken back"                   | `editor-publish-attacks`: "sees src/private.ts in an earlier commit", which now also checks that the file is named                                    |
| `editor-publish`: "runs the repo's hook, and sends nothing when it refuses"                                            | `editor-publish-attacks`: "doesn't take the words of a failing check for a git conflict", which now also checks that it failed and nothing was sent   |
| `migrateV2`: "fixture: v1 vs v2 differ only by the dropped region's warning; DM keeps everything; round trip the same" | `migrateV2`: "players see the same everything, the DM build keeps every item, and so does the way back": the same checks on the same fixture and more |
| `editor-import-attacks`: 14 tests "is dm in a player folder when the note's own setting is ..."                        | "is dm in a player folder when the note's own setting is odd, whichever way": all 14 settings, each named when it fails                               |
| `editor-import-attacks`: 3 tests "is still shown in a player folder when the note says ..."                            | "is still shown in a player folder when the note says nothing, or says so": all 3                                                                     |
| `editor-import-attacks`: 4 tests "can't be ticked: ..."                                                                | "can't be ticked, and says why": all 4                                                                                                                |
| `editor-import-attacks`: 3 tests "gives a note called Con, Aux, nul a file Windows and git take"                       | "gives notes called Con, Aux and nul files Windows and git take": all 3                                                                               |

Not cut, but no longer a real process: in `asset-audit` too big, over the total, the total's warning
and a wrong argument; in `sentinel-scan` editor code, both kinds and a missing folder; in `sync-v2-cli`
an unknown world and a lost vault (now a test of its own, "wants a world it knows and a real vault").

## Proof that the safety tests can still fail

The product code was broken for a moment, the test seen to fail, and the code put back:

- Publish: other files let through, the keys file let through, tags sent along, what is sent not
  compared with what was checked.
- Import: misspelt settings, a list as a setting and settings nothing reads let through; every note
  made DM only; Windows device names let through.
- Scans: editor code, DM text, and both at once let through; `--strict` ignored; too big files let through.
- Migration: a pin that changes who sees it; regions the DM loses.
- Sync script: a hidden note shown to players.
- Note editor: the players' preview showing a DM part, and showing a secret; the sanitizer doing nothing.
- Helpers: the remembered styles kept after a change, a new rule or a new focus; a test that writes into
  the shared build of `campaign-stores`.

## Changes to product code

One, a pure seam: `main` in `scripts/atlas/audit-assets.ts` is exported and takes its arguments.

## Provisional calls

1. Time limits are a report, not a failure.
2. The slow files are listed by hand. A new slow file is not in the list until a run names it.
3. The remembered styles read jsdom's own counter of changes. If a new jsdom drops it, every component
   test stops with a message that names the file to look at.

## Known limits

- About half of the suite's work is starting: a new process and its imports for each of 537 files.
  Sharing processes between 166 simple files took them from 48 to 18 s, but vitest then ended with an
  error of its own, so it was left out. It is the next thing to try if 3 minutes isn't reached.
- The remembered styles don't see a style that hangs on `:hover` or `:checked` when only that changes.
  No test has such a stylesheet now.

## Merge with phase6-all (2f0cf4e6, 2026-12-24)

- `migrateV2.test.ts` was the one conflict. There, players no longer get a build report, so the check
  expects no difference at all. Kept: that, and this ticket's one merged test in place of two.
- `campaign-stores.test.ts` and `editor-publish.test.ts` merged by themselves; read again, both sides
  are in: sounds without tags and no build report beside the guard on the shared build, and the warning
  for a hidden link in map text beside the shared repository.
- The 11 test files this ticket wrote or changed pass after the merge (278 tests, 68 s with 3 workers).
- The new `hidden-markers` and `pin-opens-map` tests are not in the list of slow files. The full run
  names them if they should be.
