# R-125 A town one zooms into

Status: in progress
Blocked by: nothing
Size: L, in seven steps, each with its own PR
Branch: one per step
Model: Opus
Plan: `docs/tracker/rebuild-2026-11/assets/R-125-town-plan.md`

## Why

Isak, 2026-12-30: "zooming in on a city or town and revealing another city/infinite canvas part of the app". The canvas can do
it (R-123). What lacks: a town's picture ends in a hard straight edge on the land, and it takes the DM 15 to 20 steps to get one there.

## Steps

1. The soft edge on land, in the build.
2. Its switch and live preview in the editor.
3. Add a map from the pin.
4. Show the town with its pin.
5. One mark for a town with a pin.
6. Small towns: a hint, and going in later.
7. The guide and a town to try.

## Step 1: what is built (branch `islets-and-towns`)

`blend: { into: land }` on a picture fades its edge into the map round it, in the player build. How and why: ADR-0009, "Into the
land". No map in the repo uses it yet.

- Usual settings, judged by eye: the strip is 12% of the longest side (`fade: 0.12`; the plan guessed 8%, which still showed the
  rectangle), `coast: 0.5`, `trim: 0`. The bays grow with the strip, and corners come out round.
- Tried in a copy, at 1440 x 900 and 390 x 844: the test world's towns, and two pieces of real pictures on Eloria, one of
  them fogged. Pictures: `previews/town-edge/` (not in git).
- The test world and the six real maps, both without `into`, come out byte for byte as before, but for the time of the build. With two
  towns added, the ocean and the six maps stay byte for byte the same.
- Measured once each: two towns of 1440 x 1080 took the build of the six maps from 8.6 s to 12.9 s, with all else kept.
- Tests: `landEdge.test.ts`, and additions to `blended-maps.test.ts` and `schemaV2.test.ts`.

Open after step 1:

- The edge of the fog inside a town is as hard as on any map: only the picture's own sides fade.
- A name painted at the picture's edge fades with it. `trim`, `fade` or a larger picture help.
- Where town and land differ much in colour, one still sees that a picture lies there, with a soft edge.

## Steps 2 to 4: what is built (branch `town-from-pin`)

- Left over from the review of step 1: one strip and one noise per map, so pictures side by side fade as one; the strip is at
  most 0.4 of the shorter side, and a recipe that leaves nothing is an error; a map that goes round doesn't fade left and
  right; a crumb never shows ground one had dragged to beside its map.
- Step 2: the switch "Fade its edge into the map round it", with a live preview by the build's own code. On for a new map placed
  inside another, never for one that was there. A move to the ocean takes it off; a move back doesn't put it on again.
- Step 3: "Add a map of this place…" on a pin that opens none. Name, spot and size come from the pin, all in one undo step. The width by
  the map round it is an offer ("Use it").
- Step 4: "Show the map to X…" on the pin, for each campaign that has the pin and not the map. The dialog lists all that comes
  out with it, worked out by the build's own resolver on a copy (`src/editor/model/showMap.ts`). Something else hides the map: the reason, no button.
- Walked in a copy of the test world at 1440 x 900 and 1280 x 720, up to zooming in as a player: seven clicks (pin, add, picture, Add map,
  Done, show, confirm), two more for each further campaign. Pictures: `previews/town-from-pin/` (not in git).

Open after step 4:

- "Show to" on a pin that is itself hidden doesn't name the hidden map it opens.
- A second picture laid over a fading map doesn't fade until it is switched on.

## Steps 5 to 7: what is built (branch `one-mark`)

- Left over from the review of steps 2 to 4: a pin moved or deleted during an upload or while the panel is open; the dialog names a hidden
  note's area that would stop the build; the overview in the corner has plain paper under a faded town.
- Step 5: one name and one icon for a town with a pin, said once to a screen reader. The editor keeps both names. ADR-0010, "Decided for towns".
- Step 6: a hint when a place is under 56 px on the map round it, another under 6 px. A small map is entered as late as zoom 7.2 instead of 4.
- Measured with one 20 px town, headless Chrome, processor slowed 4 times, nine runs each way, medians. Frames within 25 ms, before and after:
  wheel at 1440 x 900 in 29% and 32%, out 38% and 34%, in again 32% and 29%; pinch at 390 x 844 in 84% and 89%, out 81% and 83%, in
  again 88% and 89%. The slowest frame in: 75 and 83 ms with the wheel, 92 and 85 ms with a pinch. Not clearly slower, so the later limit stays.
- Step 7: Brindlecross and Tallowford in the test world fade into the land, the cellars don't. The guide has the size rule and the one name.
- The wide sea and old links: ADR-0010, "Changed: the wide sea", and the last lines of it.
- How close one can zoom in goes by what lies at the spot, one rule for the whole canvas: ADR-0010, "Decided by Isak: how close one can zoom in".
- Found on the way: in calm mode a wheel zoom right after a drag didn't go into the map under the pointer, and a double-click at the
  closest zoom moved the map. Both fixed.
- Pictures: `previews/one-mark/` (not in git).

Open after step 7:

- Every map in the new format has a `zoom.max`, and that one wins. New maps get 2, which is the 4 screen px; the six real lands have 2 now.
- Nothing in the test world has a pin inside the town it opens; the walk had two added in a copy.
- Not tried on a real phone, a trackpad or in Safari, nor with a real screen reader.

## Three towns in the real world

- Three of Isak's pictures lie on the real lands, DM only: no pin, not in `main.yaml`. Showing one takes `visibility` and the campaign's
  `state: open`. The player build is the same as without them, but for its time.
- A town on a coast works with what there is: lay the two coasts on each other, and `leaveOut` the painted sea.
- The six lands have `zoom.max: 2` now.

Isak said on 2026-12-31 that the pictures may be public. One city stands as "The Unseen City" until he remembers its name; then
change `name` in `world.yaml`. Players see all three since the same day (his word).

Since 2026-12-31 (the owner's words: a tick to show or hide a city; no white outline over it): the editor has one tick per inner map and
campaign, and a map that blends into the land has no rectangle. Its name lights up instead, with a ring for the keyboard.

## Done when

- A town picture put on land has no visible straight edge, on a computer and a phone, and nothing hidden shows through.
- From a pin and a picture to a town players can zoom into takes about six steps, all from the pin.
- Without the new setting the output is byte for byte what it was.

## For Isak

- After step 2, on real pictures: a soft fade, or torn paper?
- Which town first, and its picture. The real world has no town map yet.
