# R-122 One sea: maps blend into the ocean

Status: in progress (the engine, the editor, the softer sea and a sea of any colour are merged, #202, #204, #205; the recipes for the real maps are open)
Blocked by: nothing
Size: L, in four parts, each with its own PR
Branch: `ocean-blend` (part 1), `blend-controls` (part 2), `blend-softer` (part 3)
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

## Part 2: what is built

- **One switch**, "Blend into the sea", on a picture (map, "Its picture"). A map's only picture needs no picking first.
  On writes `blend: { engine: 1 }`, off takes the whole recipe away. The status line under it says when it is working.
- **"More"**, closed: how much of the edge to leave out, how softly it fades, how wide and rough the coast is, the light
  along it, how blue the sea is (what tells land from sea), the shapes left out, and "Back to the usual settings", which
  keeps the shapes. A slider saves once, when it is let go: one undo step.
- **Shapes to leave out** are drawn with the layer that areas and sounds use. The whole picture shows while the DM draws.
  Pointing at a shape in the list shows it on the map; its bin puts it back in the picture.
- **The ocean** (its panel, "Colour of the sea"): from the maps or chosen, and how far the maps' colours reach.
- **Live preview.** `scripts/atlas/editor-routes/blend.ts` has two POST routes on the save server that run the build's own
  engine and `MapBlender`. While a slider moves the picture is 640 px, at rest it is whole. `src/editor/blend/previews.ts`
  asks for one thing at a time, always the newest, and keeps the old picture until the next has loaded. A failure is said
  under the switch, with "Try again", and the original shows. Placing a map or a picture shows it blended too.
- With a campaign chosen at the top, the ocean takes no colour from maps that campaign doesn't get.
- **Tests**: `editor-blend-routes.test.ts` (the preview is pixel for pixel what `runBuild` ships, the tints too; paths
  outside and other sites are refused), `editor-blend.test.tsx` (the file on disk after switch, slider, undo and off; the
  queue; a failure), and one more check in `player-import-graph.test.ts`.
- **After the review**: a slider let go where it started ends its move too (the browser sends no `change` then); a shape
  that covers nothing of the chosen picture is refused with the reason (`src/editor/model/shapeOverlap.ts`); a picture
  whose path the preview refuses is left out of the sea like a missing one, and the message names it.

## Part 2: measured (invented maps, Chrome, a busy computer)

- 1448 x 1086 px: from a slider's move to the new small picture 122 to 175 ms, to the whole one 0.8 to 1.0 s, both
  from the same move.
- 8192 x 5460 px: 0.2 s to the small one (1.0 s the first time), 3.1 to 4.3 s to the preview's
  largest (4096 px).
- Moving the reach of the ocean's colours: a new sea about every 0.3 s.
- 803 frames while a slider moved: none without a picture.
- Looked at in headless Chrome at 1440x900 and 1280x720: switch, sliders, shapes, undo, redo, reload, a missing file, a
  map with two pictures, placing a map, and the player preview of an open and of a fogged campaign.

## Open after part 2

- The full test run and the review have not run.
- The preview is at most 4096 px on its longest side, so a larger map is a little softer in the editor than for players.
- The small picture while a slider moves has slightly other nicks in its coast than the whole one: the noise follows the
  size it is worked out at.
- The save server works on one thing at a time. While it makes a very large picture, a save waits up to a few seconds.
- After a reload of the page the pictures are asked for again. The server still has them, unless it was started again.

## Provisional calls in part 2

- The DM's view is without fog, so the coast there can differ in small nicks from a campaign's, where the fog is baked in
  first. The player preview shows the real one.
- The sliders for the edge and the fade go as far as the schema allows (30% and 50%), the one for the sea's blue to 60.
- Preview results stay in memory and are never written, so trying sliders doesn't fill the cache of the build.

## Part 3: what is built (the softer sea, engine 2)

Isak, on the first blend: the sea should go evenly from the shore to the ocean, with no sharp lines. How it works and why is
in the addendum of ADR-0009.

- **Engine 2** keeps the land of each picture and paints the water anew. New recipes get it. Engine 1 gives the bytes it
  always gave.
- **Editor**: the preview is the build's own answer, also for a map with several pictures. "Use the softer sea" changes a
  picture of the first kind over in one undo step. The fade slider says "How far out the water gets deep". The ocean's
  reach shows only while a picture of the first kind is blended.
- **Page**: the sea's picture, over it the repeating grain (`SeaGrain.tsx`), over that the maps.
- **Tests**: `engineOne.test.ts`, `softSea.test.ts`, `src/test/build/soft-sea.test.ts`,
  `src/test/editor/editor-soft-routes.test.ts`, and additions to `editor-blend.test.tsx`, `schemaV2.test.ts` and
  `blended-maps.leaflet.test.tsx`.

## Part 3: measured

- Six pictures of about 1500 px: 33 s the first time, the sea 5 s. That is a little over this ticket's half minute.
  A picture is 1.2 to 1.8 MB, the sea 0.5 MB, the grain 0.2 MB.
- A picture of 8192 x 6144 px: 19 s and 1.4 GB at the peak (engine 1: 21 s and 1.5 GB).
- The preview of a 1448 x 1086 px picture: about 0.7 s for the small one while a slider moves, 2.5 s for the whole one, 0.8 s
  for the sea. Engine 1 is quicker.
- Dragging the map in headless Chrome on a computer, at four zooms: 95% of the frames within 3.5 ms.

## Open after part 3

- The full gate and the review have not run. Not tried on a phone, nor in the editor in a browser.
- Zoomed in very far, the grain is soft and blurry, like the pictures themselves.
- Land cut at the frame can still look fairly straight in places, and a name at the edge can lose letters. `trim`, `coast`
  and shapes to leave out help.
- A letter or line of a compass or legend that a left-out shape misses stays in the sea. Draw the shape a little larger.
- The build works out each picture's coast twice. Doing it once would save about a third.

## Provisional calls in part 3

- A recipe without `engine` means the newest one.
- The map's colour `#18313f` counts as no choice, because the old editor wrote it by itself.
- The moving waves are off where the sea has its own grain.

## Part 4: what is built (a sea of any colour)

Isak: "I can't pick one universal color it should adapt to the oceans in the image." How it works is in the addendum of
ADR-0009.

- **Engine 2** finds blue, cyan, green, red, pale and grey seas by itself, and the water keeps their hue and light. Engine 1
  gives the bytes it always gave.
- **Editor**: "Click on the sea" under "More". Each click is one undo step, "Forget the clicks" takes them all back. The
  slider for how blue the sea is shows only where a number is set.
- **Tests**: `findSea.test.ts`, and additions to `editor-blend.test.tsx`, `schemaV2.test.ts` and `hidden-markers.test.ts`.
- Tried on ten maps by others (not in the repo) and on the six. Finding the sea takes about 1.5 to 2.5 s for each picture.

## Open after part 4

- Pale, rough shallows of a grey sea can stay as they are painted, and look like a light rim or a pale bay.
- Drawn foam and hatching far out in the sea stays, as names do.
- "Click on the sea" is tested as a command and a button, not yet tried in a browser.

## Provisional calls in part 4

- A sea the colour of sand isn't guessed: a map with no sea would lose its land.
- With several seas the shared deep is the middle one, by how much sea there is of each; seas far apart in colour, such as red and green, meet in blue. The way from a map's own water to it begins near the coast.

## Part 4: small fixes after the six real maps (branch `islets-and-towns`)

Judged on the six pictures with the recipes made for them. Engine 1 still gives the bytes it always gave.

- **Tiny islands** (`islets.ts`): a small round patch that is no lighter than land, with pale water round it, is land from 17 square
  thousandths on. 38 more islands show whole, and none of them is a letter.
- **Thin letters** (`shore.ts`): a stroke was dropped as foam for being small by itself. Now it stays when it is part of a sign
  that is large enough. "Foothills" is whole. No frame, hatching or foam came back.
- **The raven** (`findSea.ts`): with the frame a few thousandths wider or narrower, a purple raven on Eloria became water, in part or whole, in 7 of the 10
  frames tried. A patch by itself whose hue is far from the sea's is now no sea: 0 of 10. The other five pictures come out byte
  for byte as before. A grey sea has no hue, so there this doesn't help.
- The kept results have a new key (`shore 3`, `soft 3`).

Open:

- The ship's masts and the ends of the crab's legs on Morrowind lose strokes. They are as thin and as brown as the brushwork of the sea, so
  what would keep them brings foam back.
- An island under 17 square thousandths still goes, or leaves its pale ring (Morrowind at 883, 531 and 670, 927).
- Which small lakes and bays count as water still changes a little with the frame on every picture.

## Calm water at every zoom (branch `calm-water`)

Isak, on his real world: the ocean is grainy, and pixely when zoomed in; empty water should just go on. How and why: the last addition of
ADR-0009.

- **What it was**: the page's grain lay at 5.3 ocean units a pixel, so blocks of 15 px at a zoom of 1.5 and 85 px at the closest. The same grain was
  painted into each picture's strip of water.
- **Now**: ripples made from numbers, shown at about one size on screen at every zoom; a smooth, thin strip of water in the pictures.
- **Size** (the six real maps): each picture 45 to 125 KB smaller, a grain about 80 KB instead of 220 KB.
- **Frames**, median of 3 runs, processor slowed 4 times, with a graphics card: 95% of frames within 10 ms dragging and zooming, before and after.
  Without one (all drawn by the processor) zooming at 1440x900 goes from 10 to 18 ms; at 390x844 it stays at 10 ms.
- **Tests**: `sea-grain.test.tsx`, and changes to `softSea.test.ts` and `blended-maps.leaflet.test.tsx`.

Open: not tried on a real phone. Land and the painted lines at a shore are as soft close up as their pictures are small.
