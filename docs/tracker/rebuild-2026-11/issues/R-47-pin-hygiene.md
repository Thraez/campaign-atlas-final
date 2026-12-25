# R-47 Pin hygiene

Status: done (merged 2026-12-25)
Blocked by: -
Size: S
Branch: `fix-r46-r52-remade`
Model: Opus

Remade 2026-12-23 from its line in `docs/TODO.md`: the first version was never pushed, and the
checkout that held it is gone.

## Done

- `PIN_PRESET_IDS` (v2 validator) comes from `PIN_PRESETS`, so the two can't drift.
- `PIN_COLOR` takes 3, 4, 6 or 8 hex digits, or an rgb()/hsl() call with three numbers and an
  optional alpha. `#12345` and `rgb(,,,)` used to pass.
- A pin label with an unclosed `%%` or `:::dm`, or a `{{secret:}}` marker, fails the load, not only
  the publish scan.
- The migration's refusal of a map with no scale shows an example.
- The "pin anchors differ by about 8 px" item needed no change: since #172 both anchors sit on the
  glyph's bottom edge.
- Tests: `src/atlas/content/schemaV2.test.ts`.
