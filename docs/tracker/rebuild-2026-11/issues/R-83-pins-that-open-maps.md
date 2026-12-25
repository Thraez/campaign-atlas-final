# R-83 Pins that open maps, and the last checks of the map tree

Status: done (merged 2026-12-25)
Blocked by: R-78 (the player's story sheet)
Size: M
Branch: `phase6-gaps-world`
Model: Opus

Closes `world-5`, `world-8`, `story-two-scale-test`, `story-ocean-hover-card` and
`story-show-on-map-unnamed` of `R-79-acceptance-gaps.md`.

## What was built

- **A pin can open a map** (`world-5`). In the pin's settings the DM picks a map under **Opens a map**.
  Players see an arrow on the pin and "Opens Brindlecross" under its name. One click, tap, Enter or
  Space goes to that map, and the pin's note opens beside it. On a phone or tablet the note comes as the
  small strip of the story sheet (R-78), and the map stays free above it. Back returns to where they were,
  in one step. The note itself has a button to the map too, and the hover card says where the pin leads.
- **Only for players who get the map.** For the others the pin ships as if it had no link. The editor
  tells the DM which campaigns that is.
- **Pointing at a map shows its story in one line** (`story-ocean-hover-card`), with a mouse only, when
  the map has a note with a summary that ships.

Already closed when this ticket started: `story-two-scale-test` (R-76, `two-scales.test.ts`),
`story-show-on-map-unnamed` (R-78), and most of `world-8` (R-76: pins, areas, routes, clicks and fog on
every map). Added here for `world-8`: the frames of every map, and that each one leads into its map.

## Where things are

- `schemaV2.ts` (`PinV2.opensMap`), `v2Model.ts` (the map must exist and be another one),
  `scripts/build-atlas.ts` (`opensMapId`, only when the map is in the same output).
- `scripts/check-campaign-isolation.ts`: every `opensMapId` is a map of the output.
- `PlacementMarkers.tsx` (`PinWays`), `pinIcon.ts` (the arrow), `AtlasViewer.tsx` (`pinWays`,
  `onFrameHover`), `story/inside.ts` (`mapsToEnter`).
- `editor/panels/PinOpensMap.tsx`; `commands.ts`: `setPinOpens`, and `closeDeadWays`, which deleting a
  map and "Earlier versions" use so that no pin points at a map that is gone.
- ADR-0003, addendum "Pins that open a map".
- In the test world the pin of `the-lantern-arch` opens `brindlecross`, which only `main` gets, so every
  test that builds both campaigns covers it.

## Provisional calls (for Isak's look)

1. The click goes to the map, not to the note. On a wide screen the note opens beside the new map, below that
   as the strip, also when another story was open taller.
2. The map may be in another world (a portal).
3. While measuring, the pin opens its note like any other pin and takes no one away.
4. The link adds no visibility rule: it never shows or finds a map for a campaign.
5. The one-line card also shows for a map inside a map, not only on the ocean.
6. An unknown map in `opensMap` fails the load, like an unknown parent.

## Known limits

- The legend doesn't explain the arrow. The pin's name and its hover card do.
- A pin's browser tooltip (`title`) is set once by Leaflet, so while measuring it still says that the
  pin opens a map.
- On a phone on its side the strip covers the lower part of the map it opens, as every strip does (R-78).
- Reload or Back to a page with the note open shows it at half height, not as the strip, like any linked
  story (R-78).
- `atlas:migrate-v2` back to v1 drops the link, with a warning. v1 can't hold it.

## Checked

Automated: `pin-opens-map.test.ts` (what ships and what doesn't; without the map, the output is the same
to the byte as with no link), `campaign-isolation-scan.test.ts`, `placement-markers.test.tsx`,
`AtlasViewer.v2.test.tsx`, `atlas-canvas.test.tsx`, `editor-pin-opens-map.test.tsx`,
`editor-history-restore.test.ts`, `schemaV2.test.ts`.

By hand in headless Chrome (2026-12-24, Windows), on the two built test sites and in the editor: the
arrow, the name and the hover card; one click and Enter into the map; Back; the plain pin in the campaign
without the map; the ruler; a phone's tap; the one-line card of a map on the ocean and on a map. In the
editor: choose a map, clear it, choose one of another world, go to it, and the saved file.

After joining with R-78 (2026-12-24), again on the two built test sites. Phone (390 x 780, touch): the tap,
the strip, half and full height, Show on map, Back, a reload, a tap while another story's strip is open,
search and "Open the map" from the story. Also a phone on its side, a narrow window with the keyboard (Enter
on the pin, Escape), the campaign without the map, and a wide screen with a click, Enter, Back and search.

After the second joining (R-82): in the editor, a pin that opens a map, clearing it, choosing a map of
another world, going there, and the saved file.

## Review (2026-12-24)

Found and fixed: **a deleted world could not be brought back** from "Earlier versions". The maps of a world
that comes back were not counted, so it got no place on the ocean and the whole step was refused; the pins
that open its maps would also have lost their link. The fault came with R-82's code, the pins with R-83. Fixed in
`editor/history/restore.ts` (`assemble` starts with the list of worlds there will be), with two tests in
`editor-history-restore.test.ts`: the world with its place, what a campaign had found and the other
world's pin; and a world whose own pin opens a map that is gone.

Not checked: a real phone, an iPhone, a screen reader. The full test suite and the gate run when the
branches of this round are merged.
