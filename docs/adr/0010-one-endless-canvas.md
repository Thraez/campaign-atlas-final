# 0010. One endless canvas: maps lie inside maps and grow as you zoom

Status: accepted (Isak, 2026-12-25). Replaces "a seamless canvas below the world level" under "Options rejected" in
ADR-0003, and the lines about it in `GOALS.md` and `NON_GOALS.md`. The data model of ADR-0003 stays.

## Why

Isak: "It grows like Apple's infinite canvas", "zooming is extremely important", and "we might need to be able to go
multiple maps deep": ocean, continent, city, tavern. Today a map lies in its parent as an outline. Past a certain
zoom the canvas swaps the parent for the child, with a short fade. The ground stays in place, but the player sees a door.

## Decision

**What is on screen is one scene. The current map is only the scene's ruler.**

- The canvas draws a map with what is round it: its parents behind it, the maps beside it, and the maps inside it, each at its
  own place, scale and rotation (the transforms of `mapTree.ts`). A child's picture lies in its parent before one "enters" it.
- The view (`ocean` or one map) and the handoff stay. They decide which map's pixels are the coordinates, which
  map the address, breadcrumb, panel and music belong to, and nothing one can see. A handoff may change no pixel, so it
  needs no fade.
- The ruler has to change on the way: a tavern can be a millionth of the ocean, and one set of coordinates for all of
  it would make browser elements millions of pixels wide. After each handoff the numbers are small again.
- No tiling engine and no global coordinates in the files. Every map keeps its own pixels, scale and fog.

**How a map appears.** By its size on screen, never by a click or a timer: below a small size it is only its mark; then
its picture fades in over the parent's, and is whole well before the handoff. Zooming out runs the same way back. With
reduced motion the picture is there or not, without the fade.

**Names and pins** appear by size too. Each has a rank, big, medium or small; a better rank shows earlier and wins
where two would overlap. The names of a child map show as soon as its picture is large enough to hold them.

**A mark on everything one can go into**: a thin outline and a small sign by the name while the map is small. Both go as its
picture comes in.

**Only what is near is loaded.** A map's small copy comes first, its whole picture when it is on screen larger than that
copy. What is off screen, or far too small or too large, is not in the page.

## Player safety

- The canvas draws only what is in that campaign's `atlas.json`. A hidden map is not in it, so there is no mark, gap, name or
  request for it.
- A map on a hidden or fogged part of any map above it stays out, and so does one whose picture reaches there past its own
  edge (R-124, ADR-0004 rules 4 and 9). The same holds for each pin, area, route and sound on a map that ships.
- A mark shows only on a map this player can open.

## Options rejected

- **One huge picture or tile pyramid of the world.** Every new tavern would mean building the world again, and fog per
  campaign would multiply it.
- **A new map engine (WebGL).** It might be smoother, but pins, fog, drawing, keyboard and the editor would all have to be made
  again before February. Look at it again if the measured frames are poor on a real phone.
- **Keep the fade.** It is a door, only a soft one.

## Consequences

- The crossfade of P-05 goes once the scene is drawn on both sides of a handoff.
- `CanvasLayers.tsx` splits: the scene (which maps, where, how visible) becomes a pure function with tests; drawing follows it.
- Fitting a map, deep links, search and the breadcrumb work as before.

## Decided while building part 1 (R-123, 2026-12-26)

- **The scene does not know the current map.** `scene.ts` works from the ground under the camera and the screen, so a handoff
  gives the same list. A rule that asks "is this the current map?" is a jump on screen.
- **The world has one up.** A map that lies turned in the world stays turned when one is in it. In the editor the map being
  worked on stands straight, so there a handoff into a turned map still turns.
- **One shape for a map in its frame:** one scale, whole and centred. A frame with other proportions no longer stretches it.
- **When what shows.** A map's picture comes in over one and a half zoom levels and is whole a quarter of a level before the
  zoom at which a zoom out leaves it. Outline and sign go with it, the name a little later. A map on the ocean always has its picture.
- **Leaving a map.** Its own `zoom.min` can put that off by at most one and a half levels, or a map would stay the ruler far out.
- **Beside the map one is in**, a zoom in goes to the neighbour or the parent under the pointer.
- **Limits.** Furthest out is the ocean's fit from every map. Closest is the limit of the deepest map under the pointer, so one
  wheel or pinch goes on through all of them.
- **One sea.** With an ocean, its colour and the maps' colours in it lie under every map. A map's own water counts only in an
  atlas without an ocean. The editor's preview does the same.
- **Copies beside a map that wraps** come only as the map fills the screen: on the ocean they would lie over its neighbours.
- **What is in the page:** maps within 0.3 of a screen, from 4 pixels to half a million wide, and at most 40.
- **Every large picture has a small copy**, also of a map inside another. The whole one is asked for when the map is larger
  on screen than the copy, and stays from then on.
- **The wheel is one movement** that runs on over handoffs. With reduced motion it goes in steps.
  A pinch ends as the fingers lift, so that the next one is heard.
- **While the map moves the waves rest**, and the page (address, menus) follows when the browser has time.
- The crossfade and the settling after a handoff (`HandoffCrossfade`, `MapZoomSettle`) are gone.
- The keyboard stops only at the maps directly inside the view. Those deeper down can be pressed, but are no tab stop.
