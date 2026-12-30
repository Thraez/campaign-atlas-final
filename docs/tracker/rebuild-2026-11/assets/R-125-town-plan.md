# Zoom into a town: what is missing, and the plan

Read from the code on `names-and-pins` (2026-12-30, last commit fe278656). Reading only: nothing was run, built or
looked at in a browser. Numbers marked **calculated** come from the formulas, **guess** needs an eye on the screen.
Left out: the six land maps on the ocean, the table window, sound.

## 1. The DM's way today

From "a pin for the town and a picture of the town" to "players zoom into it":

| Step                                                    | Where                                                              | Clicks             |
| ------------------------------------------------------- | ------------------------------------------------------------------ | ------------------ |
| Add map, choose the file, Add map                       | `AddMapPanel.tsx`; it goes inside the map on screen by itself (70) | 3-4                |
| Shrink it and drag it to the pin, often zooming between | `AlignLayer.tsx`, `AlignPanel.tsx`                                 | 2-6                |
| Done                                                    | `EditorPage.tsx:522`                                               | 1                  |
| Pick the pin, Opens a map, choose it                    | `PinOpensMap.tsx:28-54`                                            | 3                  |
| Pick the map; Players and Found, for each campaign      | `WhoSees.tsx:61-86`                                                | 5 for one campaign |

About 15-20 clicks and drags, and nothing leads from one step to the next.

What works: turning (round handle, 15 degree snap), drawing the place, matching two places, exact numbers. Add is
one undo step, each drag another, choosing a map for a pin another. Deleting a map closes the pins that led there.
Maps start hidden.

Gaps, from code:

1. **The pin has no way to start.** `PinOpensMap` lists maps that exist and returns nothing when there is no other map.
2. **It comes in far too big and in the wrong place.** `defaultFrame` (`commands.ts:146-156`) is a third of the
   parent, at its middle or where the camera is, never at the pin.
3. **The scale is never worked out.** The parent's miles per pixel and the frame give the town's width, but
   `AddMapPanel.tsx:314-336` asks for it, and blank means no distances in the town.
4. **A shown pin can lead to a hidden map.** "Show to" (`showMany.ts`) shows the pin and its note, never the map it opens.
   Players then get a plain pin. `PinOpensMap.tsx:33-36, 61-65` says so but offers nothing.
5. **No warning for a place that is too small.** A frame may be 0.01 parent px (`cleanFrame`, 130-139); the
   validator only wants more than 0 (`schemaV2.ts:861-874`).
6. `docs/DM_GUIDE.md`, "Add a map inside a map", has none of: the pin, Draw its place, the size, showing it to players.

## 2. The player's way today

Works: a thin outline, the name and the "you can go in" sign, and a pin that says "Opens ..." and goes there. The town's
picture comes in from about 21% of the screen and is whole at about 59% (calculated, normal frame). Its pins follow,
the parent's go. No jump at the handoff.

Gaps:

1. **The town ends in a straight hard edge on the land.** `ScenePicture.tsx` draws the child as a plain rectangle.
   `blend` only knows the sea: engine 1 lets land end in a rough coast (`edgeAlpha.ts`), engine 2 paints sand and
   water round it. Nothing softens an edge on land.
2. **Two marks for one town.** A town with a pin and a map has the map's name at the middle of its frame
   (`pins.ts:253-271`, always wins) and the pin's icon and same name there too. The icon lies on the name and the pin's
   own name gives way.
3. **A very small town** (under 4 px) still shows an outline, a name and a sign (`scene.ts:265-268`), so it can be found.
   It is enough; no extra hint is planned.

**Getting lost:** breadcrumb, Back, the address, search, zooming out to the ocean from anywhere, and the canvas
sliding back to the nearest map after a drag. Nothing important is missing.

## 3. Limits

- **Depth:** 32 maps deep in one zoom (`MAX_STEPS`). Fine.
- **Ocean 200000 wide > continent > town > tavern works in numbers.** With continents about 62000 wide it is
  roughly 14 zoom levels in all (calculated). Each map has its own ruler, so nothing loses precision.
- **The limit that bites is the size of the frame.** The canvas enters a child at parent zoom 4 at the latest
  (`OceanZoomLimit.tsx:23`, `zoomHandoff.ts:162`), 16 screen px for each parent px. A frame whose shorter side is under
  _screen height / 16_ parent px is entered before it fills the screen: 56 px on a 900 px high screen, 68 on 1080, 90 on
  1440 (calculated). At 10 px the town becomes "the current map" while it is 160 px on screen: its address, legend
  and all its pins on a stamp. Under about 1 px it can hardly be reached by zooming.
- **A town at true size is too small.** On a continent of about 3000 miles and 1450 px, a town is about 1 px. Draw it
  bigger than life, as map makers do, or put a region map between.
- **A map drawn wider than 524288 px on screen is dropped** (`HUGE_PX`, `scene.ts`). For a 1450 px parent this
  matters only with a frame under about 16 px at the town's closest zoom (calculated). Then a soft edge would show the
  sea's colour. Keeping frames above that is the answer, not a larger limit.
- **For the agent on the ocean:** the farthest zoom out is clamped at -6 (`OceanZoomLimit.tsx:17,53`). An ocean 200000
  wide needs about -7.1 on a 1440 px screen, so only about 46% of it would be seen at once (calculated).

## 4. Decisions

**D1. The edge is softened in the build, after the fog, never in the browser.** ADR-0009 already refused browser masks:
heavy on phones, and the untrimmed picture would ship. The blend step sits in the right place
(`campaignStore.ts:119-200`).

**D2. It is a second kind of `blend`, not a new system:** `blend: { into: land }`; without `into` it is the sea, as now.
Schema, kept results, live preview, panel, `trim`, `leaveOut`, small copy and scans are all reused. A picture blends into one
or the other. A harbour town on the parent's coast uses `land`: sea and land both fade into the parent's own.

**D3. The look:** opacity goes from 1 to 0 over a strip along the edge, with an uneven line from the noise that makes the coasts
(`edgeNoise`). No light, sand or paint. It must reach exactly 0 at the outer pixel. Defaults: strip 8% of the longest
side, unevenness 0.5, trim 0 (all **guesses**, to be judged on real pictures). `fade`, `coast`, `trim` and `leaveOut` keep
their names; `sea`, `glow`, `land` with `into: land` are errors.

**D4. Which sides:** one picture on the map: all four. Several: only sides on the map's own border, so pictures side by
side get no seams. A picture turned on its map with others beside it: none. The sides are part of the kept key.

**D5. On for new maps put inside another, off for everything that exists.** Written out in `world.yaml`, so no old map
changes a byte. One switch turns it off: a floor plan whose walls reach the edge should not fade. When a map goes to the
ocean, `into: land` is taken off in the same step; when an ocean map goes inside another, a sea recipe stays.

**D6. Player safety.** The strip is made from the bytes that would have shipped, after the fog, multiplied by the picture's
own transparency, so nothing hidden comes back. Pixels faded out whole are zeroed. A fogged picture stays `.fog.png`.
What shows through is the parent's picture that player already has, fogged. A map on hidden or fogged ground still stays out
(R-124). The recipe never ships. It gives nothing to the sea's colour or tint. The untouched original goes on being
looked for by the scans through `blended: true`.

**D7. The pin is where a town map starts.** "Add a map of this place..." on the pin opens the panel that exists, filled in.
Picture, place and the pin's link are one undo step.

**D8. Default size from a pin: shorter side 90 parent px**, at most a third of the parent (**guess**; it is what fills a
1440 px high screen at zoom 4). When the DM typed a width it stays a number for distances; it doesn't size the frame,
since true size is too small.

**D9. Width left blank = worked out** from the frame and the parent's scale, and shown as a suggestion, not written
silently: towns are drawn bigger than life, so the number would often be wrong by a lot.

**D10. One mark per town.** While a shipped pin that opens a map lies inside that map's frame, the map's own name isn't
drawn: the pin carries it. Worked out in the browser from what shipped, never in the build.

**D11. Showing a town is offered, never done along.** Next to "these players don't have this map" comes a button. A
map may hold things the DM has marked for players already, so it says what comes out.

Not doing: a browser mask, a hint for "more inside", automatic tint or colour matching, sizing by true miles, a longer
way home than what exists.

## 5. Steps, one PR each, in order

**Start after `names-and-pins` is merged.** Steps 5 and 6 touch files it changes.

### Step 1. The soft edge on land, in the build

- `src/atlas/content/schemaV2.ts`: `into?: "sea" | "land"` in `BlendV2`, the allowed keys, `readBlend` (refuse the sea's keys).
- `scripts/atlas/ocean/landEdge.ts` (new, small): opacity from the distance to the fading sides, `edgeNoise`, `smooth`, and the
  shapes left out (share `leftOut` of `landMask.ts`). Lay it on with `applyBlend`, which needs only `alpha` and `glow`:
  make `sea` not part of what it takes.
- `scripts/atlas/ocean/recipe.ts`: the land recipe and its defaults, apart from `blendRecipe`.
- `scripts/atlas/build/blendMaps.ts`: a land path with its own kept key (`"land 1"`), returning no `gives`; `isSoft` is false for it.
  `campaignStore.ts:175-199`: pass the sides; call `ships` only when there is something to give; say "can't fade into the map
  round it" in its error, not "the sea".
- Check each user of `isBlended` (`ScenePicture`, `SceneMarks`, `SceneLayer`, `AtlasCanvas`, `PinLayer`). A child has no
  paper and keeps its outline, so nothing should change; the name's `--blended` look needs an eye.
- Tests: a new `scripts/atlas/ocean/landEdge.test.ts` (0 at the outer pixel, 1 in the middle, same bytes twice, picked sides
  only); `schemaV2.test.ts`; `src/test/build/blended-maps.test.ts` (two sources that differ only under fog give the
  same file; a fogged one stays `.fog.png`; no recipe in `atlas.json`; the ocean's sea is the same with and without it; the original as
  output is still caught); all present blend tests untouched.
- An addition to ADR-0009.
- Done when: a build of a world without `into` is byte for byte the same, and a test town fades on all sides on the fogged and the
  open map, with the safety scans clean.

### Step 2. The switch in the editor

- `src/editor/blend/BlendPanel.tsx`: on a map inside another, "Fade its edge into the map round it", with How wide, How uneven, Cut off
  the border, and Leave out. The sea switch stays as a second choice; one turns the other off.
- `src/editor/model/blend.ts` (command, usual settings), `usualBlend` keeps `into`; `commands.ts` `addMap`, `nestMap`, `moveToOcean` as in D5.
- `scripts/atlas/editor-routes/blend.ts` and `useBlend.ts`: the preview through the same land path; keep these pictures out of
  `seaRequest` and `pictureOn`, or a town would colour the sea.
- Tests: `editor-blend.test.tsx`, `editor-blend-routes.test.ts` (preview equals build), `blend-one-sea.test.tsx`, `editor-map-tools.test.ts`.
- Done when: the DM sees the soft edge while placing the town, undo takes it back, and Isak has seen it on one light and one dark
  picture. The guessed defaults are settled here.

### Step 3. Add a map from the pin

- `PinOpensMap.tsx`: "Add a map of this place...", also when there is no other map. `Inspector.tsx`, `EditorPage.tsx` (`addMaps`, 544-561):
  parent = this map, name = the pin's, spot = the pin's.
- `uploadMaps.ts:63-76`, `commands.ts`: size by D8, and `setPinOpens` in the same command. Find the pin again by its object after the
  upload: a pin has no id and its place in the list can change.
- `AddMapPanel.tsx`: the worked-out width by D9 in `AlignPanel.tsx`, where the size is known: "About 12 miles wide by the map round it. Use it."
- Tests: `editor-pin-opens-map.test.tsx`, `editor-map-tools.test.ts` (one undo takes back map, place and link; pin at the map's
  corner; the pin deleted during the upload).
- Done when: pin, button, file, Add, one drag, Done: about 6 actions, and the pin opens the town.

### Step 4. Show the town with its pin

- `PinOpensMap.tsx:61-65`: for each campaign without the map "Show it to <campaign>": who sees it = Players, state = Found, in one undo step. No
  button when something else hides it (a map further out, fog, an area); then the reason, as now.
- Before it is done, list what comes out with it, by comparing the verdicts before and after, as `showMany.ts` does (`seenBy`; share it,
  don't copy it). "Show to" on a pin names the hidden map it opens and offers the same.
- Tests: `editor-show-many.test.ts`, `editor-pin-opens-map.test.tsx`: another campaign gets nothing new; a map on fog is not offered.
- Done when: the DM can go from hidden to shown without leaving the pin, and nothing comes out that wasn't listed.

### Step 5. One mark for a town with a pin

- `src/atlas/canvas/pins.ts:253-298`, `names.ts`: D10. The map's name comes back when no pin for it is in the page or drawn.
- The outline stays the thing the Tab key and a screen reader find (`SceneMarks.tsx:176-232`); check that it isn't said twice.
- Tests: `src/test/canvas/names.test.ts`, `pins.test.ts`, `pin-layer.leaflet.test.tsx`: hidden pin = map name; pin outside the
  frame = both; no flicker either way through the handoff.
- Done when: one name and one icon at every zoom on the way in.

### Step 6. Small towns

- A hint in `AlignPanel.tsx` when the shorter side is under 56 parent px: "Small: it opens before it fills the screen. Make it bigger, or put a
  map of the region between." At under 4 px it says that players can hardly reach it (**guess**). A hint, not a validator error: old
  files must go on building.
- A later limit for going in: 7 instead of 4 (**guess**), as one constant used for the handoff only (`SceneLayer.tsx:231`,
  `ZoomHandoff.tsx:114,191`, `zoomAnchor.ts`, `ViewZoomCeiling.tsx`, `PinLayer.tsx:535`, `SoundscapeLayer.tsx:62`). The general limit stays 4.
  All six must use the same number, or a zoom could stop short or the names jump. Raise `maxZoom` in `AtlasCanvas.tsx:332` only if
  Leaflet clamps before `ViewZoomCeiling` does.
- Tests: `zoom-limits.test.ts`, `scene.test.ts`, `view-zoom-ceiling*.test.tsx`: a 10 px frame is entered only once it fills a
  900 and a 1440 px high screen; frames of 90 px and more behave as before; no pixel changes at a handoff.
- Frame times need measuring again: the parent's picture is scaled up more. If phones suffer, keep only the hint.
- Done when: a 20 px town opens like a large one.

### Step 7. The guide and a town to try

- `docs/DM_GUIDE.md`: "A town you can zoom into", from the pin to the players, with the size rule and the edge switch. Shorten "Add a map inside a map".
- `content-next/quessaly/_atlas/world.yaml`: `into: land` on brindlecross and tallowford; mirefold-cellars without it.
- A walk through ocean > continent > town > cellar and back on desktop and phone sizes, both as DM and as player.
- Done when: someone who has never done it gets a town on the map with only the guide.

If time is short: steps 1-3 give most of it. 4 is small and stops a common mistake. 5-6 polish.

## 6. For Isak

1. After step 2, on real pictures: does the edge look right (a soft fade with an uneven line), or should it look like torn paper? Torn is the
   same step with a narrow strip and more unevenness.
2. Which town comes first, and does he have a picture? The real world has no town map, so without one there is nothing to zoom into.

Everything else is decided above and can be changed later without losing work.

## Not checked

- Nothing was seen on screen. The look of the edge and the overlap of icon and name are read from code.
- Whether pins are clear enough to aim at under the half see-through picture while placing it (they are drawn and not clickable, `EditorPage.tsx:1663-1670`).
- Real sizes of the coming ocean maps; the numbers use continents about 62000 wide.
