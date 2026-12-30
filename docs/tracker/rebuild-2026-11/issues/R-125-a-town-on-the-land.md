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

- The editor doesn't know it yet (step 2). Until then its preview treats such a picture as one that blends into the sea, and
  the town colours the sea there. Players never get that.
- The edge of the fog inside a town is as hard as on any map: only the picture's own sides fade.
- A name painted at the picture's edge fades with it. `trim`, `fade` or a larger picture help.
- Where town and land differ much in colour, one still sees that a picture lies there, with a soft edge.

## Done when

- A town picture put on land has no visible straight edge, on a computer and a phone, and nothing hidden shows through.
- From a pin and a picture to a town players can zoom into takes about six steps, all from the pin.
- Without the new setting the output is byte for byte what it was.

## For Isak

- After step 2, on real pictures: a soft fade, or torn paper?
- Which town first, and its picture. The real world has no town map yet.
