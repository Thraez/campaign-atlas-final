# R-123 One endless canvas

Status: in progress (part 1)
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
