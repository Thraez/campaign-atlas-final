# R-122 One sea: maps blend into the ocean

Status: in progress (part 1 is built on the branch, not reviewed or merged; parts 2 to 4 are open)
Blocked by: nothing
Size: L, in four parts, each with its own PR
Branch: `ocean-blend`
Model: Opus
Design: `docs/adr/0009-one-sea-blended-maps.md`

## Why

Isak, 2026-12-25: maps must blend into the background, the background must look like a nice ocean, and the ocean in a
picture should run over into the base ocean's colours. "The goal of this is that I should be able to put all of my worlds'
continents, maps, etc into one huge world map." It must last, take new functions and have a lot to tune.

## Parts

1. **Engine and build.** The four steps as pure functions with tests, the settings in the schema, the kept results, the
   build per campaign after fog, and the player's canvas that stacks the pictures. No map uses it until its recipe is
   written, so the live site stays the same.
2. **The editor.** On a picture: "Blend into the sea" on or off, a live preview, sliders for the settings, and drawing the
   shapes to leave out. On the ocean: its colour, reach and texture. Undo as everywhere.
3. **The ocean.** The water's texture and depth, still under calm mode and less motion, light on phones.
4. **Isak's own maps.** Recipes for the six pictures, Isak looks at it in the editor and says yes, then it goes live.

## Done when

- A picture with a recipe has no visible edge on the ocean or inside its map, on a computer and a phone.
- Without a recipe the output is byte for byte what it was.
- The safety tests of ADR-0009 pass: a hidden map, and pixels under fog, change nothing that ships.
- The build of six pictures takes less than half a minute the first time, and next to nothing when nothing changed.

## Known from the sketch

- Colour alone finds the land in all six pictures. Small islands that touch a left-out shape are cut or dropped.
- Names in the sea stay when the sea fades only near the picture's edge.
- Land counted as sea stains the ocean, so the tint only takes sea well away from anything that is not sea.
- The sketch is throwaway code: `docs/tracker/rebuild-2026-11/assets/R-122-sketch.mjs`.

## Part 1: what is built

- **Settings** in `src/atlas/content/schemaV2.ts`: `blend` on a picture, `color`, `reach` and `texture` on the ocean.
  Strict, all optional, with limits. The recipe never reaches a player's `atlas.json`.
- **Engine** in `scripts/atlas/ocean/`: `landMask`, `edgeAlpha`, `coastGlow`, `seaTint`, put together in
  `blendPicture.ts`. It works at 1536 px at most and spreads the result over the full picture.
- **Build** in `scripts/atlas/build/blendMaps.ts` and `campaignStore.ts`: per campaign, after fog. Kept results are in
  `.atlas-cache/ocean` (`keptResults.ts`, ignored by git, dropped after 30 days unused).
- **Scan**: `check-fog-safety` reads the blended files too. It stops when a fogged picture ships without fog because
  another map blended it, and when it can't read the source of a blended one.
- **Canvas** in `src/atlas/canvas/`: the sea's tint under all pictures, and no paper, outline or arrival box round a
  blended map. The outline still takes the click, the keyboard still shows it, and the name lights up instead.
- **Tests**: `scripts/atlas/ocean/ocean.test.ts`, `src/test/build/blended-maps.test.ts` (with both safety tests of the
  ADR), `src/test/canvas/blended-maps.leaflet.test.tsx`, and additions to `schemaV2.test.ts` and `hidden-markers.test.ts`.

## Part 1: measured (invented world, drawn maps, a busy computer)

- Two campaigns, five blended pictures: first build 10.6 s, second 1.6 s.
- The six real pictures, in a scratch folder only: 1.5 to 2.0 s each, 2.0 to 2.3 MB in, 1.5 to 1.8 MB out. A tint is 2 to
  21 KB.
- A picture of 8192 x 5460 px: 11 s and 1.5 GB at the peak. The engine stays at 0.5 GB, which is the picture itself; the rest is
  the lossless WebP encoder.
- Dragging the map with the processor slowed 4 times: half the frames within 3.4 ms, 95% within 10.1 ms. Without blending
  the same: 3.4 and 10.0 ms.
- Looked at in Chrome at 1440 px and 390x844, on the ocean, in a map and in a map with two pictures, open and with fog.
- Without a recipe: the invented world's output (18 files) was the same as from `main`, apart from version and date.

## Open after part 1

- The full gate and the review have not run.
- Two maps with very different sea colours that lie close together meet in a fairly quick change of colour. A larger
  `reach` or a fixed `color` helps; part 3 looks at it with the water's texture.
- Land that fog cuts off ends in a straight line, because a rough coast there would be a guess about what the fog hides.
- Where two blended maps overlap, a click goes to the upper one, also on its clear sea.
- With very strong contrast, faint steps of colour show in the open sea. Part 3's texture should cover them.
- On pictures far larger than 1536 px the cut coast is a little soft.
- Labels near a picture's edge are cut until `trim` and `coast` are set for that picture (part 4).

## Provisional calls

- Every canvas with a blended picture gets a tint, also with only one: otherwise its sea would end on the default blue.
- `land: auto` is a fixed number (9), not measured per picture, so a small repaint can't move a coast.
- A fogged blended picture stays `.fog.png`, because the fog scan only takes those.
- `texture` is accepted and checked, but nothing reads it until part 3.
- The editor's own canvas shows the source pictures until the live preview of part 2.
