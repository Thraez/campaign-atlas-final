# R-95 Package updates: the major versions left

Status: in-review
Blocked by: nothing
Size: M
Branch: `package-updates`
Model: Opus

2026-12-24: `npm audit fix` without major versions took the warnings from 27 to 14. `npm audit --omit=dev` finds
nothing in what the site ships. The full gate passed on it.

2026-12-25, the rest, all in development tools. 14 warnings became 6:

1. `sharp` 0.34 to 0.35.6. The real atlas and the test world, fog included, were built with both: all 16 pictures
   have the same pixels, and the files the same size. A damaged PNG is now refused, not guessed at; one test held one.
   The checks that keep a hidden or fogged map's picture out of a store skipped a picture they couldn't decode; now
   that stops the build.
2. `vite` 5 to 6.4.6, the smallest step without its warnings, and `vitest` 3 to 4 with `@vitest/coverage-v8`, which
   needs it. `poolOptions` became `maxWorkers`; the environment variable is `VITEST_MAX_WORKERS`. The output format is named
   in the config, and the retry rule (`shardOutcome.ts`) knows vitest 4's words for a late worker.

Left: 2 high ones in `jsdom` 20 and its `parse5`, which only read our own text, in tests. Version 29 breaks
`src/test/helpers/styleMemo.ts` (7 tests), which leans on the insides of version 20: see first if 29 is fast enough
without it. Also 4 moderate ones in `workbox-build` (`glob`, `minimatch`), which writes the offline copy from our own file names
at build time. No newer version of it without them fits; look again now and then. Vite 8 with Vitest 5 stays
eval-2026-10/07.
