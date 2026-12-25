# R-46 A fog shape with no area is refused

Status: done (merged 2026-12-25)
Blocked by: -
Size: S
Branch: `fix-r46-r52-remade`
Model: Opus

Remade 2026-12-23 from its line in `docs/TODO.md`: the first version was never pushed, and the
checkout that held it is gone.

## Done

- One rule, `fogShapeProblem` (`src/atlas/fog/fogShape.ts`): at least 3 distinct points, not all on
  one line. The v1 loader, the v2 campaign-file validator (new: a flat v2 conceal hid nothing and
  passed) and the fog editor all use it.
- The editor stores shapes as they are saved (whole pixels) and refuses one that is flat after
  rounding: drawing keeps its points and says why; the region, route and pin helpers say nothing was
  revealed. An already flat shape is a blocking issue.
- Tests: `src/test/fog/fog-shape-area.test.ts`.
