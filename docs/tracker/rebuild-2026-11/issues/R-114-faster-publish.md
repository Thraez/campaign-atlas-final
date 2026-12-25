# R-114 A faster publish when only the content changed

Status: ready-for-human (Isak's go; not needed for the MVP, they said on 2026-12-25 that the present speed is fine for February)
Blocked by: none. Decide after H-04: the switch to private hosting may make this unnecessary
Size: S
Branch: `faster-publish`
Model: Opus

## Why

Isak fixes a name in a note and sends it. The players see it about 7.5 minutes later, and about 6 of those are GitHub running
every test again ([R-112](R-112-plain-words-publish.md), measured once). R-112 guesses about 2 minutes without them.

## What is there today

- Every push to `main` starts `.github/workflows/publish-atlas.yml` (line 17). `verify` (types, lint, format, line 41) and
  `test` (all tests, line 63) run side by side. `build` waits for both (line 80), `deploy` waits for `build` (line 133).
- `build` runs `npm run atlas:publish` (line 125): the strict player build, the sites, then every scan in
  `scripts/atlas/scanRegistry.ts`. The secret and derived checks are in that list (lines 55 to 65).
- A newer push cancels the run before it (line 34). So the last push may never have been tested.
- The editor's **Send to GitHub** commits the content folder only (`scripts/atlas/editor-publish/push.ts:2`).
- Some tests read the real `content/`. Found: `src/test/build/resolver-site-unchanged.test.ts` (no two notes with one name),
  `src/test/check-vault-content.test.ts:205` and `scripts/atlas/loadAtlasModel.test.ts:21`. Skipping every test would lose these.
- The private way, `.github/workflows/deploy-private.yml`, runs no tests at all. It builds, scans and sends (line 85).

## Design

**The rule.** The full tests are skipped only when every file that differs from the last tested commit is a content file.
Anything else, or any doubt, runs them all.
**A content file** is under `content/`, is a plain file (no link, not executable), and ends in `.md`, `.yaml`, `.yml`, `.webp`,
`.png`, `.jpg`, `.jpeg`, `.ogg`, `.m4a` or `.mp3`, or is a `.gitkeep`. Not content: `atlas.config.json`,
`content-next/` (the test world, which many tests copy), `public/`, `docs/`, the workflows. A file moved in from elsewhere counts at both places (`--no-renames`).
**The last tested commit** is the newest commit of this workflow on `main` where the step "Run tests" itself ended in
success. GitHub's list of runs and their steps tells this. A run that skipped the tests is green too, but never counts. So ten content
pushes in a row are all compared with the same tested commit, and small changes cannot add up unseen.
**The comparison** is between the two sets of files (`git diff --raw -z --no-renames <tested> <this>`), not the list of commits.

| Case                                                                        | What happens                                                        |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| First run, or no tested commit among the last 50 runs                       | all tests                                                           |
| Code was pushed, its tests failed or were cancelled, then content is pushed | the code still differs from the tested commit: all tests            |
| Tests passed, but the build, a scan or the sending failed                   | the tests count; the build and scans run again anyway               |
| A revert of content                                                         | fast                                                                |
| A revert of code                                                            | the code differs: all tests. Back to exactly the tested files: fast |
| GitHub doesn't answer, the commit can't be fetched, the script fails        | all tests                                                           |
| The tested commit is over 30 days old                                       | all tests, because GitHub's machine changes too                     |
| Started by hand (**Run workflow**)                                          | all tests, always                                                   |

**Where it sits.** One new step at the start of the `test` job, not a new job and no `if:` on a job. A skipped job makes the
jobs after it skip too, and the usual cure (`always()`) could let a publish past a failed scan. The step writes
`fast=yes` or nothing. The full tests run on `if: steps.decide.outputs.fast != 'yes'`, so no answer means all tests. On `yes` a short
list of tests that read `content/` runs instead. The run's summary page says which way was taken and why.
Only the `test` job gets the extra permission `actions: read`.
**Never skipped, on any path:** `verify`, the refusal of private hosting on Pages, the strict player build, every scan in the
registry (secret, derived, isolation, fog, images, player files and the rest), and the rule that only a scanned site is sent.
A changed scan is a code change, so it is tested.

## Private hosting and the monthly limit

- After H-04 `publish-atlas.yml` is off ([PRIVATE-HOSTING.md](../../../PRIVATE-HOSTING.md), part 9). A private **send** runs no tests, so it
  is fast already, and this ticket would save nothing there. The price: on GitHub nothing runs the tests then. Only the local gate does.
- That guide gives a private repository about 2,000 free minutes a month. Public is free. By R-112's numbers a full run costs
  at least 7.5 minutes, so at most about 260 a month. My guess is 10 or more, since jobs that run side by side are billed
  apart and each is rounded up: 200 or fewer.
- If tests are wanted before a private send, use the same script there, with its own list of runs. The first one runs everything.

## Out of scope

Faster tests (R-94), fewer checks in the local gate, a fast way for `docs/` or code, any change to `deploy-private.yml`.

## Steps

1. Write the rule as a plain function in `scripts/dev/publishTests.ts`: runs and changed files in, `fast` or `all` plus a reason out.
2. Write its tests first: each row of the table, odd file names, a link, a file moved from `src/` to `content/`.
3. Add the small script that asks GitHub, fetches the tested commit and calls the function. Any error means `all`.
4. Search again for tests that read the real `content/`, and put them in a list like `scripts/dev/safety-tests.txt`.
5. Change the `test` job. Extend `src/test/safety-ci-and-docs.test.ts`: no job has an `if:`, the build and scans have no condition,
   the full tests run when the answer is missing.
6. Change "about ten minutes" in `docs/DM_GUIDE.md:295`, `docs/QUICK_START.md:71` and `docs/VISIBILITY_AND_PLAYER_SAFETY.md:335`.

## How to test

The full local gate and an Opus review. Then on `main`: the merge itself must run all tests. A change to one note must take the
fast way, and so must a second one, naming the same tested commit. A run started by hand must run all. Note the times here.

## Done when

- A content push is live in about 3 minutes or less, with every scan in its log.
- Every row of the table has a test, and the run says why it skipped or ran the tests.

## Questions for Isak

1. Build it at all? Recommended: not before H-04. Afterwards only if the site stays on GitHub Pages.
2. After the switch no tests run on GitHub. Is the local gate enough? Recommended: yes, it is what a merge waits for today.
3. Is 30 days right for a full run anyway? Recommended: yes.

Checked on 2026-12-25: the files named above, by reading. Not checked: run times, GitHub's prices, and its list of runs
and steps. Those come from R-112, the hosting guide and what I know of GitHub. Look at one real run before step 3.
