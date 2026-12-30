# R-124 A map stays off the hidden ground of every map above it

Status: built, waiting for review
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

## What was built

All three cases were real, also the third: with a city drawn round a hidden lair, a map in the city lying on the lair shipped.

- `src/atlas/geometry/mapPlace.ts`: the transform the canvas draws by (`childToParent`) and `frameQuads`, moved there so the
  canvas, the resolver, the editor and the scan share one.
- `src/atlas/content/ground.ts`: what a map covers on a map further up, through every frame between: its frame, and its
  pictures past its own edge. The copies beside a map that wraps count, both its own and those of the map under it.
- `resolveCampaign`: tests that ground against the fog (rule 4) and hiding regions (rule 9) of every map above. Reasons
  `ground-fogged` and `ground-in-hidden-region`, with `over` naming the map and the area. What sits in such a map goes with it.
- The editor says why in the map's own reason, lists such maps under "Hidden together with it" and "still under fog", and the
  Publish check has a line for each, for example "Tinker Lane is left out. Part of it lies over ground under fog on Oskmark.
  Move it off, or show that ground."
- `check-fog-safety` looks for it by itself (`scripts/atlas/mapOverFog.ts`, `clipper-lib`), exit 15.
- **What sits on a map that ships** (pins, areas, routes, sounds) is tested on every map above too (`placesOn` in `ground.ts`,
  `onGroundAbove` in the resolver), by the same rules as on its own map and with the same two reasons: what counts as touching,
  an area drawn round a hidden one, a route that stops at a hidden pin, a sound that rides on an area, and what becomes of a
  pin's note. So a pin of a city drawn round a hidden lair is out when it lies on the lair. The editor and the Publish check
  list these with the map they are on. The scan tests them against the fog of every map above: exit 15, a sound 21.

## Decisions

- **The exception in rule 9** stays for what it was made for: a kingdom or city drawn round a hidden area ships. For a map further
  in it holds only when that map and every map between go round the area too.
- **A picture past its map's edge is tested, not clipped.** The verdict then rests on what is in the build and not on how the
  canvas draws, and blended coasts (R-122) keep their edge. How see-through a picture is there doesn't count, and neither does
  a map between being drawn over the zone: a doubtful case stays out.
  Only what is drawn past the edge is tested so. The part on the map is the map's own ground and keeps the exception, so a
  picture half a pixel too wide doesn't hide a city drawn round a lair.
- **Beside a map that wraps only its pictures repeat**, in the canvas, the resolver and the scan alike. When it is such a copy that
  lies on the hidden ground, the reason says so and that wrapping can be turned off (`copy` in `over`).
- The scan stops with an error that names the map when fog lies too far out for `clipper-lib` to count. The publish then fails.
- **Off a map further up is not under its fog.** Only a frame wholly off its own fogged parent still counts as fogged, as before.
- **Things on a map that wraps count on its copies too**, since the flat map draws them there. The same goes for the copies of the
  map above.
- What lies on its map's own box skips the fog test above: that map ships, so its whole box was found lit there. Likewise it is
  only tested against hidden areas that come near that box. Without this the work grew faster than the atlas (R-84).
- An area hidden only because of a map above hides nothing itself, as with rule 9 on its own map.
- Quads carried through several maps are drawn in by a millionth of a pixel, so rounding hides no map or area that only shares an edge.

No verdict changed in `content/`, `content-next/` or the v2 fixtures.

## Not covered

- The size of a pin's mark or name: a pin beside hidden ground ships, and its name can be drawn over that ground, as on its own
  map. For R-123 part 2 to weigh.
- The scan tests fog only. Nothing apart from the resolver checks the hidden areas of the maps above, nor did it before.
- Two maps beside each other: one that reaches over its neighbour's hidden ground is not tested against it.
