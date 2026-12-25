# R-54 A faster test suite, without the redundant tests

Status: done (merged 2026-12-25)
Blocked by: R-61 (stacked on its branch)
Size: S
Branch: `test-audit`
Model: Opus

Asked for by Isak on 2026-12-23: audit the tests and cut what takes time without value.

## Found

- 435 files, 5,718 tests. Most of the time was not spent testing: every file started a browser
  stand-in (jsdom), and 267 of the 310 `.ts` files never use one.
- The script tests started each script through `npx`, which looks the tool up again every time.
- Few tests repeat each other. Three files did.

## Done

- jsdom only for `.test.tsx`, and for the 43 `.test.ts` files that ask for it with
  `// @vitest-environment jsdom` on line 1.
- Script tests start scripts through `src/test/helpers/runScript.ts`.
- Up to 6 workers where the machine has the memory and cores for it; still 3 on small ones.
- Removed `example.test.ts` (tested nothing), `notes/playerNotes.test.ts` and `yaml/dump.test.ts`
  (repeats of `player-notes.test.ts` and `yaml-dump.test.ts`, where their one case of their own each
  now lives). 17 tests fewer.
- No player-safety, visibility or scan test was removed or changed in what it checks.

The four shards took 7 min 13 s before and 3 min 16 s after, on Isak's PC (2026-12-23).
