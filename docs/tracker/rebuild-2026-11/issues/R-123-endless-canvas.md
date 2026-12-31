# R-123 One endless canvas

Status: all five parts are built: 1 (#206), 2 (#208), 3 (#212), 4 (#211) and 5, the table window. Open: Isak's look, and what "open" says below
Blocked by: nothing
Size: XL, in five parts, each with its own PR
Branch: one for each part; the last is `table-window`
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

- Not tried on a real phone, a trackpad or in Safari.
- Done in part 2: the slow handoffs, a neighbour's pins, names over each other, things that came or went all at once at a
  handoff, and getting lost at sea.
- In the editor a handoff into a turned map turns the screen.

## Part 1: provisional calls

- The numbers in ADR-0010 for when a picture, outline and name show are a first choice. Isak looks at them.
- Small copies make the published site somewhat larger: one light WebP for each large map inside another.

## Part 2: built (2026-12-30)

By the plan in `assets/R-123-part-2-plan.md`. The decisions are in ADR-0010, "Decided while building part 2".

- **How early it shows**: early, medium or late, in the editor under a pin's look. `src/atlas/pins/rank.ts`.
- `src/atlas/canvas/names.ts` works out ahead which names stand; `pins.ts` which pins are in the page; `PinLayer.tsx` draws both, for
  every map in sight. A pin of a map inside shows before one is in it, and a neighbour's pins are there after a drag.
- `src/atlas/map/MapShapes.tsx` and `src/atlas/canvas/SceneShapes.tsx`: the areas, routes and grid of every map in sight. Only what
  the campaign's `atlas.json` ships; nothing counts or hints at the rest.
- `src/atlas/map/settledMap.tsx`: the legend, minimap, scale bar and credits wait until the map is still.
- `src/atlas/canvas/panBack.ts` and `KeepInReach.tsx`: the canvas slides back from the empty sea.
- On a turned map a place now moves clear of the story sheet, and the scale bar is right.

Not as planned: at most 300 pins instead of 600 (measured, below); pins off the screen aren't drawn while the canvas moves; the
pin's shadow is painted instead of a filter; parts of the page are held back in a handoff instead of being split into smaller ones.

## Part 2: measured

In headless Chrome with the processor slowed 4 times, a fresh page for each run, five runs, medians. The invented world, four levels
deep, filled up to 200 pins, 12 areas and 8 routes on each map; one map turned, one that wraps. The three numbers are the first zoom
in, the way out, and in again; the pinch goes three levels deep, not into the inn. "Before" is this branch with the pins (step 4), but not yet the shapes and the tuning.

| Frames under 25 ms (goal: 95%)     | Before              | After               |
| ---------------------------------- | ------------------- | ------------------- |
| Wheel, 1440x900, 200 pins a map    | 10.5 / 31.6 / 8.1%  | 31.1 / 46.2 / 34.9% |
| Pinch, 390x844, 200 pins a map     | 34.3 / 54.4 / 24.6% | 74.4 / 76.1 / 69.2% |
| Wheel, the invented world as it is | not measured        | 80.2 / 85.2 / 82%   |
| Pinch, the invented world as it is | not measured        | 99.6 / 100 / 100%   |

- **The goal of 95% is missed** with 200 pins a map, with the wheel by far. With few pins, as the real maps have today, the pinch
  meets it and the wheel does not.
- **Handoff frames** (goal: none over 50 ms), 200 pins a map: before, every one was over; the medians were 65 to 165 ms. After: medians
  25 to 93 ms, 22 of 60 over with the wheel and 15 of 35 with the pinch, the longest 110 ms. The first handoff of a page is the slowest. In
  the world as it is: none over, the longest 48 ms.
- **Pins made in a handoff** (goal: none): none.
- Long tasks (over 50 ms) in one zoom, 200 pins a map, medians: 33 to 41 before, 0 to 3 after.
- Another program used the computer. Before and after ran in turns. The wheel with 200 pins had a moderate load, the other three rows a
  heavy one, so those are rather too low. Compare the rows' two columns, not the rows with each other. Runs under other loads differed by
  20 points and more.
- **Pictures either side of each handoff**: the change is within one point of that of any other step of the zoom of the same size, on
  both screen sizes. With reduced motion up to 2.8 points more, as the legend, minimap and scale bar then change without a fade.

## Part 2: the review (2026-12-30)

A code review and a playtest in headless Chrome. Fixed, each with a test:

- An area whose note has its pin on another map threw the view there. It opens the story where one is.
- With more than 300 pins in sight, the open story's pin or the one with the focus could be left out. They go first now.
- A story sheet made taller moved the map for a pin pressed long ago. It clears one that is on screen.
- After a drag onto a map beside it, the breadcrumb, minimap and scale stayed those of the old map. See ADR-0010, "A pan can
  change the map too". Such a change is a step of its own for Back, as one by a zoom is.
- Land hidden under the minimap or the buttons counted as seen, so the canvas did not slide back.
- The pin of the open story has a ring, and always its name.
- A map's name stood over it after one had gone in. It is gone before a map can be the current one.
- On a touch screen a tapped pin kept its label after Back. Labels under the pointer are only for a pointer that can hover, and a
  hover card goes with Back.
- After Back out of a map its neighbours were missing for one frame.
- In the editor the picked pin lost its name at the first click in the panel. "Size on the map" is now "How early it shows": early,
  medium or late. The pin's picture has one size.

Looked at, and right: the legend, minimap and scale bar go over 0.2 seconds after the wheel's glide ends, in two fades of 0.1.

Accepted: the mark or name of a shown pin near a map's edge can lie over a neighbour's hidden ground. It covers that ground and
reveals nothing (left open by R-124).

## Part 2: open

- A drag back onto a map that lies inside the current one goes into it only at the next zoom, and where the zoom is closer than
  the other map allows, the current one stays.
- Not tried on a real phone, a trackpad or in Safari.
- The wheel with 200 pins on every map, on a slow device, is smooth but for the very first zoom in. While the map zooms, pins and
  their names are painted on one surface (`pinSurface.ts`), names coming and going and pins that come late included. Frames
  within 25 ms, before and after the names (4x slowdown, with a GPU, medians of 5 runs on a busy Mac, so not comparable with
  the numbers above): wheel in 77 to 87%, out 73 to 96%, in again 83 to 97%; pinch 91 to 94%, 88 to 95%, 89 to 96%. What is left
  is mostly script, as pins, areas and routes come into the page.
- At the end of a zoom a name can move by up to half a pixel, when its element takes over from the painting.
- A map with more than 300 pins has only 300 of them in the page at once.
- The name of a pin, unlike that of a map, can still lie under a map's large arrival name.
- In the editor a handoff into a turned map turns the screen, and other maps' pins don't show there.

## Part 2: provisional calls

Isak looks at these:

- How early a land's pins show from outside, and which kinds are big: capital, region, monument, player base, and a medium pin that
  leads to a map.
- People, shops and items show their name only when pointed at, as before.
- Lost at sea: the canvas slides back, without a button. Since R-125 only from past the ocean's edge, and a zoom in over open
  sea ends at the sea's own depth (ADR-0010, "how close one can zoom in").
- Legend, minimap, scale bar and credits change 0.2 seconds after the map stops.

## Part 3: built (2026-12-31)

Plan: `../assets/R-123-part-3-plan.md`. One sound for the whole canvas, by what is on screen and how close one is.

- One rule for every map and the ocean (`src/atlas/sound/resolveSoundscape.ts`): the smallest place that fills half the screen wins, or
  that one has zoomed in on as far as it goes (`depthAt`). The sound round it goes on where a place has none.
- The ocean can have a sound of its own (`ocean.sound` in `atlas.yaml`, with the world it comes from and who hears it). The real world's hum is
  that one now, instead of a copy on each land. The editor sets it under **Sound of the sea**, and History has it.
- One engine: a zoom from sea to town never breaks a sound that goes on, two are heard at most, and one that couldn't be loaded is asked for again.
- The scans know `ocean.sound`, and a hidden map sound no longer passes for a shipped one.

Two Opus reviews; one must-fix (more than two sounds at once) and three smaller ones, all fixed, then clean.

Open: not heard on a real phone or by the owner. After a failed load nothing plays until one moves. The scan compares a map's sounds by
place, not by file.

## Part 5: built (2026-12-31)

Plan: `../assets/R-123-part-5-plan.md`. What was decided: ADR-0010, "Decided while building the table window". For the DM:
`docs/DM_GUIDE.md`, "Show the map on a big screen".

- The table gets a real player build of one campaign that passed every scan, on this computer only, in a window that follows the DM:
  Follow me, Hold still, Show now, Blank.
- A hide makes it dark first, then builds. Text that was changed is handed out no more.
- To make a reveal faster the seas are kept between builds. On the real world, one run each: hide to dark 0.3 s, a reveal 12.5 s
  (20 s before), a hide until light again 8.9 s (17 s before).

Reviewed by Opus in rounds until clean. Each round but the last found a way for withdrawn text to stay or for the table to stay dark; each
has a test that fails without its fix.

Played through as a session night (one run): the table follows in about 0.1 s, a prepared reveal shows in 0.8 s, a hide, a new name or
fog is dark for 6 to 12 s, and the first opening takes about 30 s. Nothing hidden was seen on it. Seven rough spots were fixed after it. A
card opened without its pin now shows only when players have every pin of its note.

Open:

- Not tried on a real second screen, or on Windows.
- A hide is noticed just after it is saved, so the guide says: Blank first when it matters.
- A new name or a fixed typo in one makes the table dark for some seconds.
