# R-71 Map tools and lists in the new editor

Status: done (merged 2026-12-25)
Blocked by: R-70 (its list, section 1, lines 3 to 5 and 8 to 18)
Size: L
Branch: `phase6-ux-map`
Model: Opus

What the old editor could do on a map, the new one now does too, so the old one can go. It also closes six
entries of R-79: `world-2`, `editor-ocean-stacking`, `safety-hidden-area-picture`,
`fog-list-misses-sounds`, `fog-under-fog-list-incomplete`, `editor-world-cannot-be-removed`.

## What was built

- **On this map** (task bar): one list of the pins, areas, routes, sounds and maps on the map. Search,
  and filter by kind, who sees it, kind of note and tag. Pointing at a row marks it on the map, a click
  goes there, the pencil opens its settings. A second tab lists the world's notes with no pin.
- **Routes**: drag a small dot to add a point, right-click a point to remove it, drop a point on a pin
  to stop there. The same as a list, for the keyboard. Notes for the DM about a route.
- **Areas and routes**: move a whole area by its middle handle or by numbers; copy an area or a route.
- **Fog**: an exact reach for the brush, and a list of the shapes with a bin for each.
- **Ruler** and **View** on the canvas: hide pictures, areas, routes or pins while working, and the
  small map. Ruler and small map are the player site's own.
- **Add map** takes several images in one step, and SVG files.
- **Pictures of a map**: fit the width or height, centre, reset, a little larger or smaller, nudge, a
  name, and Alt on a corner to resize around the middle.
- **Maps that overlap**: "Place map" says what a map lies over and under, on the ocean and inside a map,
  with "Bring to front" and "Send to back". Players zoom and click into the one on top.
- **Hide area** lists sounds too, and says that the map picture itself does not change.
- **Still under fog** lists routes, areas and sounds too.
- **Delete world** in a world's settings, when it has no maps and no notes.

## Where things are

- `src/editor/model/`: `onMap.ts`, `mapEdits.ts`, `shift.ts`, `fogShapes.ts`, `underFog.ts`,
  `placeLayer.ts`, `addMaps.ts`, `svgMap.ts`, `stacking.ts`; `deleteWorld` in `world.ts`.
- `src/editor/canvas/`: `RouteItem.tsx`, `ViewTools.tsx`, `MarkedShape.tsx`, `cameraFor.ts`.
- `src/editor/panels/`: `OnMapPanel.tsx`, `RoutePoints.tsx`, `FogShapeList.tsx`, `PlacePicture.tsx`,
  `AreaPlace.tsx`. Also `useMapEdits.ts` and `uploadMaps.ts`.
- Shared with the player site: `ocean/zoomHandoff.ts` (which map a zoom enters) and
  `canvas/CanvasLayers.tsx` (maps are drawn in their order, also after it changes).
- A picture's `name` is new in schema v2: addendum in ADR-0003 (proposed).

## Provisional calls (for Isak's look)

1. A copy starts as DM only. A copied area then hides what is inside it, as a new one does; a message
   says so.
2. When a change takes away the stop that kept a route from players, the route becomes DM only for the
   campaigns that would now see it, and a message says so. This also holds when they would only see it
   later, once they find the map or its fog is cleared, and when another stop still hides the route.
3. A picture's name and the DM's notes about a route are never built into any output.
4. An SVG is drawn once as a PNG (longest side 4096 pixels unless changed, 256 to 8192). The SVG itself
   is not stored: it can hold scripts and hidden layers. One that shows pictures or shapes from other files is
   refused.
5. Several maps at once start hidden, side by side, with no scale; each is placed after that.
6. What "View" hides is for this screen only and comes back after a reload.
7. A small map on top of a large one is waited for: zooming over it does not go into the large one.
8. "Bring to front" for a map inside a map also moves it in the list of maps inside that map.
9. An empty world is deleted without a question, with Undo. Pictures and player keys in its folder stay.

## Known limits

- An SVG that uses fonts the computer lacks, or styles from other files, is drawn without them
  and without a warning: look at the map after adding it.
- While a map is being placed it is drawn above the others, whatever its order.
- Two maps in the same spot have their names over each other.
- With a pin right in the middle of a picked area, the area's middle handle covers it: close the area to
  reach the pin.
- "Cover it with fog" from a hidden area is not built; the hint points to Fog.
- Notes about a route are kept in `world.yaml`. In a public repository anyone can read that file, as with
  every DM note there. The box for them says so when the atlas is public.
- Overlapping maps were checked in the editor and by unit tests, not in a built player site.

## After the review (2026-12-24)

- Taking a hidden stop away now protects the route on an unfound map, a DM only map and under fog too
  (call 2). Before, it checked only what players saw at that moment.
- The notes box no longer says "Only you read this". The names of pictures and sounds now say "not on
  the players' site", which is true in a public repository as well.
- An SVG that takes shapes from another file is refused, like one with outside pictures.
- Took in `phase6-all` at 6141abe4. One conflict, the imports of `EditorPage.tsx`: both sides kept, so Find
  goes to a note's place and routes can still be dropped on pins.

## Checked

Automated: `editor-map-tools.test.ts` (commands, against the build's resolver), `editor-map-panels.test.tsx`,
`editor-page.test.tsx`, `editor-campaigns-areas-fog.test.ts`, `zoomHandoff.test.ts`,
`frames-and-pictures.test.tsx`, and `dm-only-map-words.test.ts` (a player build of both campaigns holds
neither a route's notes nor a picture's name).

By hand in headless Chrome on the test world (2026-12-24, Windows, 1400x850 and 1024x768): each part above.
