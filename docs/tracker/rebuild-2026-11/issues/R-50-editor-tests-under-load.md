# R-50 Whole-editor tests get time to mount

Status: done (merged 2026-12-25)
Blocked by: -
Size: S
Branch: `fix-r46-r52-remade`
Model: Opus

Remade 2026-12-23 from its line in `docs/TODO.md`: the first version was never pushed, and the
checkout that held it is gone.

## Done

- `src/test/setup.ts` sets Testing Library's wait limit to 15 s (default 1 s). A wait still ends as
  soon as its condition holds, so only a real failure takes longer.
