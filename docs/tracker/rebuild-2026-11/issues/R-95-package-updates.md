# R-95 Package updates: the major versions left

Status: open
Blocked by: nothing
Size: M
Model: Opus

2026-12-24: `npm audit fix` without major versions took the warnings from 27 to 14. `npm audit --omit=dev` finds
nothing in what the site ships. The full gate passed on it.

Left, all in development tools, each its own commit with the gate after it:

1. `sharp` 0.34 to 0.35 (faults in the image libraries). It handles pictures the DM adds, so it goes first. Maps
   must stay lossless: compare the pixels of a built map before and after.
2. `vitest` 3 to 4 with `@vitest/coverage-v8`. The worker settings in `vitest.config.ts` change name.
3. `vite` 5 to a version without the warnings, with its plugins. Check the player build, the offline copy and the editor's gate.
4. `jsdom` 20 to 29.
