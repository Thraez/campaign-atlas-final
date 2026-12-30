# R-123 One endless canvas

Status: part 1 built and reviewed; parts 2 to 5 open
Blocked by: nothing
Size: XL, in five parts, each with its own PR
Branch: `zoom-world`
Model: Opus
Design: `docs/adr/0010-one-endless-canvas.md`

## Why

Isak's most important wish for 1 February 2027: zoom from the ocean into a continent, a city and a tavern, as on an endless
canvas, without a click, a jump or a loading screen.

## Parts

1. **The scene.** Parents behind, neighbours beside, children inside, by size on screen; a handoff changes no pixel; the
   mark. In the player's view, and in the editor where it uses the same canvas.
2. **Names and pins by size**: ranks, no overlap, the names of a child map before one is in it.
3. **Sound**: the music of the place one zooms into fades in, the outer one fades out; a place without music keeps what plays;
   nothing before the first click; muted stays muted.
4. **The six continents** as maps of their own on the ocean, pins moved along. Isak looks before it goes live.
5. **The table window**: a second window for the big screen that shows only what players may see and changes at once.

## Done when (part 1)

- In the invented world, a wheel and a pinch go from the ocean to the deepest map and back. Just before and just after each
  handoff the pictures lie on the same ground, within one pixel, also with a rotated map.
- Four levels deep works, and a child drawn quite differently from its parent (a floor plan in a town).
- No request and no element for a map that is far off screen or hidden.
- With the processor slowed 4 times, 95% of the frames while zooming stay under 25 ms.
- Address, breadcrumb, Back, search, keyboard and reduced motion work as before.

## Part 1: built (2026-12-26)

- `src/atlas/canvas/scene.ts` decides which maps are on screen, where and how visible. `SceneLayer.tsx`, `ScenePicture.tsx` and
  `SceneMarks.tsx` draw it. `wheelGlide.ts` makes the wheel one movement. `ViewTurn.tsx` turns the map.
- A handoff keeps every picture element where it is. The crossfade and the settling are gone.
- An outline and a small sign on every map one can go into; both go as its picture comes in.
- Maps inside other maps get a small copy in the build too. Without it the ocean asked for their whole pictures.
- Pinches one right after another all count (`quickPinch.ts`). Leaflet dropped each that came within a quarter of a second of the last.
- The editor uses the same canvas: its map stands straight, and its blend preview shows one sea in every view.
- The decisions are in ADR-0010, "Decided while building part 1".

## Part 1: measured

In headless Chrome with the invented world, four levels deep: a turned map, a town in it and a floor plan in the town. All of
it at 1440x900 with the wheel and at 390x844.

- **Handoffs**, four in and four out: the maps' boxes move at most 0.05 px. Compared by picture, blocks of 96 px shift at most
  0.44 px on the computer and 0.28 px on the phone's size. At most 1% of the pixels change visibly in any of them.
- **Frames with the processor slowed 4 times**: the pinch has 98.4 to 99.5% under 25 ms (its frames come faster there, so more of them count). The wheel has 94 to 97%
  once the maps have been seen, and 89 to 93.5% on the very first zoom in. A game ran on the same computer, and runs differ by some
  points. So the goal of 95% is met with the pinch, about met with the wheel, and **not on the first zoom in**.
- What is slow there: the first frame or two of each handoff (100 to 200 ms, slowed) when React draws the new view's pins, names and
  panel for the first time.
- **Requests**: on the ocean only small copies, or the picture itself where it is no larger than one. A town's picture is
  asked for when it shows in the land round it, the inn's when it shows in the town. Off screen or far too large: not in the page.
  Nothing in the site's files names the hidden map of the test world.

## Part 1: the review (2026-12-30)

A code review, a player-safety review and a playtest in headless Chrome. Fixed, each with a test:

- Zooming in near a map's edge switched between the map and the ocean again and again. Only the pointer decides now; the middle
  of the screen counts when there is no pointer.
- On a slow device a second quick drag was taken back. The canvas never applies a camera it reported itself.
- A pinch inside one view did not say that the zoom had changed, so the ocean did not settle and names kept their old sizes.
- A child map's outline lay over routes and other shapes and took their clicks. The order is areas, outlines, then the rest.
- The card of an area swallowed the wheel. The wheel now goes to the map, and the card closes on a zoom.
- A map picked in search left the old note open.
- A pinch whose fingers also moved could pick the wrong map. It goes by the ground under the fingers now.

Safety: nothing hidden newly reaches a player's build. What a map two levels up hides was R-124, now built.

## Part 1: open

- The first zoom in (above). Next to try: the new view's pins and names a frame after the handoff.
- Not tried on a real phone, a trackpad or in Safari.
- Dragging onto a neighbour does not make it the current map until one zooms, so its pins are not there yet (part 2).
- Names can lie over each other (part 2).
- At a handoff the pins, routes, area outlines, legend and scale bar come or go all at once (part 2).
- One can drag far out into empty sea, and nothing points back (part 2: keep some map in reach, or show the way back).
- In the editor a handoff into a turned map turns the screen.

## Part 1: provisional calls

- The numbers in ADR-0010 for when a picture, outline and name show are a first choice. Isak looks at them.
- Small copies make the published site somewhat larger: one light WebP for each large map inside another.
