# R-122 One sea: maps blend into the ocean

Status: in progress (part 1)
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
