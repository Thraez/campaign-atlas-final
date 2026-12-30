# R-124 A map stays off the hidden ground of every map above it

Status: open
Blocked by: R-123 part 1
Size: M
Model: Opus, with an adversarial player-safety review

Found by the safety review of R-123 part 1 (2026-12-30).

## What is wrong

A child map's frame is tested only against its direct parent's hiding zones and fog, and only the part that lies on that
parent (`src/atlas/content/resolveCampaign.ts`, the `frameHidden` pass and `frameUnderFog`). Since R-123 a map is drawn on
every map above it, so an open map can lie over ground that a map two levels up hides or fogs. This happens when:

- a frame sticks out past its parent's edge;
- a layer is wider than its own map;
- a parent wholly contains a hidden zone (the exception in rule 9) and a child lies on that ground. Read from the rules,
  not built.

Everything drawn there already ships to that campaign and can be opened, so no hidden text or picture leaks. A player
does see a place drawn on ground that should look empty. `content-next` has no such case.

## Done when

- `resolveCampaign` carries each frame up through all maps above it and tests it against the hiding zones and the fog of each.
- A layer that passes its map's edge is tested the same way, or its picture is clipped at the edge.
- `check-fog-safety` repeats the fog part.
- A test for each of the three cases, in two campaigns; with the guard broken it goes red.

Before R-123 part 4 (the six continents).
