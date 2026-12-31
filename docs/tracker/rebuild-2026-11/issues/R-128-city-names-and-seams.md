# R-128 A place for a city's name, and the seams close up

Status: done (2026-12-31, #226), touch and a real phone not tried
Blocked by: none
Size: S
Model: Opus

Part 1 is from `docs/TODO.md`, section 4.

## What is wrong

1. **A small city's name lies over a name painted on the land**: Dustbank over "Ousbaink", Xhalteah over "Port of Cimera".
2. **Two straight seams in Eloria's picture** close up beside Dustbank (`?map=eloria&cx=219&cy=548&cz=3` at 1440 x 900).

## Done when

1. The DM can say at which side of a map its name stands, and no name of the three cities covers a painted one. Without the
   setting nothing moves, and that of a hidden map isn't in the player build.
2. The cause is known, and fixed if it is ours.

## What was built

1. `nameSide` on a map that lies in another, in `world.yaml`: `above`, `below`, `left` or `right`; left out, the name is over
   the middle as before. In the editor: **Its name**, where the map is placed.
   - The name touches that side of the picture, so it lies clear of it at every zoom (`nameSpotOf` and `nameBoxOf` in
     `pins.ts`). Its size, its fade, how it gives way to other names, and how it shows for the pointer and the focus stay.
   - The side is that of the map round it, also for a map that lies turned there.
   - A move to another map or to the ocean takes the setting off: it goes by what is painted there.
   - A press on such a name is one on the city's picture, and the pointer shows it (`namePress.ts`). The name still lets the pointer
     through: a pin, an area or a route under it keeps its own presses, and a name that has faded takes none.
   - Dustbank and Xhalteah have theirs below, The Unseen City left, over the sea.
2. Nothing. See below.

## The seams

- **Not ours: they come from the browser when it draws without the graphics card.** It then scales a large picture in blocks, each by
  itself, and the blocks don't quite meet. The pictures and the build are whole: with the graphics card (Chrome on an M2 Pro, Metal)
  the same build at the same place has no seam, at zoom 2 and 3, on a normal and a sharp screen. The shots that showed them were
  made without it.
- Who sees them: a player whose browser has hardware acceleration off or no usable graphics card, on every land, close up.
- Tried without the graphics card: a layer of its own, `image-rendering`, and the picture at its own size scaled up change nothing.
  `filter: brightness(1)` on the picture takes the seams away.
- Not put in: it gives each picture one more drawing step, also for all who have no seams, and what that costs in a zoom isn't measured.

## Decisions

- Four sides, no free place: one choice does for all three cities, and it can't end up far from the city.
- A pin that carries the city's name keeps it at the pin (R-125).

## Open

- While a map is being placed its name isn't drawn, so the DM sees the new side after **Done**.
- On an ocean where the land itself lies turned, the side turns with the land while the name stays upright, so it can touch a corner of the
  picture. No land lies turned now.
- If a player does see the seams: put the filter in only where there is no graphics card, after measuring a zoom there.
