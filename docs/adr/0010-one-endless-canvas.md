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
- A map inside a hidden or fogged part of its parent stays out, as today.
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
