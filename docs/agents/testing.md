# Tests: what runs when, and what a test must be worth

Why, with sources: `docs/research/2026-12-lasting-tests.md`. Numbers of our own suite:
`docs/research/2026-12-test-suite-audit.md`. The time limits are our own choice, not from a source.

## What runs when

| Moment                                              | What                                                                  | Limit                        |
| --------------------------------------------------- | --------------------------------------------------------------------- | ---------------------------- |
| While working                                       | the test you write or fix, by name                                    | seconds                      |
| Commit on a rebuild branch (`ATLAS_QUICK_COMMIT=1`) | types, lint, format                                                   | 1 minute                     |
| Merge of two branches                               | types (`scripts/pre-merge-commit.sh`; git skips it on a fast-forward) | 1 minute                     |
| Every now and then: once a few branches are joined  | the safety tests, `npm run test:safety`                               | 2 minutes                    |
| All branches of a round joined                      | every test once, `npm run test:ci`                                    | 7 minutes                    |
| Pull request to `main`                              | `npm run gate`                                                        | no limit; nothing is skipped |

- No tests at every commit or every merge (Isak, 2026-12-24).
- Git's hooks are shared by all worktrees. `npm install` on a branch without the merge hook in its
  `package.json` takes the hook away for all: run `npx simple-git-hooks` on a newer branch after it.
- One full run at a time, with nothing else testing: 6 minutes against 9 on a busy computer.
- Tests of what players may see run whole, never picked by what changed: a leak can come from a content or
  config file that no import leads to.
- A new test of what players may see goes into `scripts/dev/safety-tests.txt` when it is quick.
- If you change a test file, run that whole file, not only your case.
- Over the limit? Make a ticket and fix the slowest files. Don't raise the limit.

## A red test

1. Run the file alone. Red again: a fault. Fix the code; change the test only if what it asks for is no
   longer wanted, and say so in the commit.
2. Green alone means unreliable, not fine. Write it down (the round's script does, in
   `unreliable-tests.log`). Twice means a ticket.
3. Never make a test pass by loosening what it checks, skipping it or adding a wait.

## What a test must be worth

- It checks what a user, a file or another program gets, not how the code does it, and not the source text or
  a class name.
- It can fail. For a safety test: break the guard, see it go red, put it back.
- It waits for a condition, never a fixed time. A limit on speed counts work, or uses
  `src/test/helpers/quickest.ts`.
- It is as small as the fault allows: pure logic first, then a screen in jsdom, then a real build on a shared
  world, then git or another process. A git test costs about 30 times a pure one.
- One fault, one test. Look for the existing test first and add a case there.

## Taking a test away

Good reasons: what it checks is gone; it can't fail; it repeats the code; another test goes red for the same
fault, seen by breaking the code. That two tests run the same lines is no reason. A test of what players may
see goes only with that last proof, written in the ticket.

At the end of each phase: look at the ten slowest files and at `unreliable-tests.log`, and clean up.
