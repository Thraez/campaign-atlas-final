# R-91 Big maps and many pins

Status: done (merged 2026-12-25)
Blocked by: R-84 (its "Found, not fixed")
Size: M
Branch: `phase6-size-2`
Model: Opus

R-84 made the invented big world and found three things it left alone: the ocean loads every world map at full size,
200 pins block a slow phone and their names lie on top of each other, and two searches grow faster than the atlas.

## Built, and where it is

**A small copy of each big world map**

- `scripts/atlas/build/smallMap.ts` makes it, called by `planMapImages` (`build/campaignStore.ts`). It is made from
  the picture as it ships, so after the fog is painted out and the metadata is gone. A fogged one gets the fog
  painted out again at its own size.
- It is `layer.small` in `atlas.json`, named by its content (`<hash>.webp`, or `<hash>.fog.png` with fog), in the
  campaign's own store, and in the list of pictures. The fog scan reads it like the whole picture (13, 16, 17, 27).
  The campaign scan and the picture privacy scan go over every file and reference, so they read it too.
- `src/atlas/canvas/CanvasLayers.tsx`: the ocean shows the copy. The whole picture comes over it when the map is in
  view and larger on screen than the copy has pixels; then the copy goes. On the map itself the copy stands in until
  the whole picture shows. A copy that can't be loaded gives way to the whole picture.
- Found in review and fixed: the copy went 300 ms after the whole picture had loaded, also when the browser was still
  decoding it. The map was blank until that was done. The copy now goes after the whole picture shows.
- Saving for offline asks for the copy on the ocean, and for both on a map (`AtlasViewer.tsx`).
- The whole picture is as it was, without loss. Publish doesn't list a map as changed because it got a copy.

**Names and pins**

- `src/atlas/pins/labelLayout.ts`: a name stands only where it has room. The most important pins choose first; the
  others show their name on pointing or focus, and it appears by itself when zooming makes room. This replaces the
  old rule of zoom and priority (`labelVisibility.ts`, removed).
- `src/atlas/pins/measureLabels.ts`: all names are measured in one go. Leaflet measured the page for each.
- `src/atlas/map/PlacementMarkers.tsx`: pins go on in groups of 40, the most important first.
- A press where the areas of several pins overlap opens the pin whose middle is nearest. The area for a finger is
  twice as wide as the mark, so the pin on top took the presses of its neighbours. With a mouse the area is
  smaller now (28 px), so the pin that lights up is the one that opens (`src/index.css`).
- Two old faults found here: names were placed for the wrong zoom when a map opened, and a note with several pins on
  one map gave them the same key.

**The two searches**

- `pinLocationFindings` (`scripts/check-campaign-isolation.ts`) looks hidden pins up by map and note.
- `lineOfId` (`scripts/atlas/editor-publish/content.ts`) reads a file's ids once. An id with other characters than
  letters, digits, `_` and `-` is still searched for as before.
- Both are out of the `KNOWN` list of `holds-at-size.test.ts`.

## Measured

As in R-84: headless Chrome, 390 x 844, processor slowed four times, the site of one invented campaign from this
computer. Slow line: 9 Mbit, 170 ms. Two other agents used the computer: **read the figures as rough.**

| What                                               | Before         | After        |
| -------------------------------------------------- | -------------- | ------------ |
| Map pictures the ocean loads                       | 32 MB          | 57 KB        |
| Ocean on the slow line, both maps there            | 63 to 66 s     | 3.3 s        |
| The same with one of the two under fog             | not measured   | 6.5 s (2 MB) |
| First load in all                                  | some 35 MB     | 2.7 MB       |
| Crowded map (200 pins): longest block, median of 5 | 1.4 to 2.3 s   | 0.5 to 0.6 s |
| All blocks together while it loads                 | 2.8 to 4.7 s   | 1.4 to 2.3 s |
| Longest block when zooming there                   | 0.35 to 0.66 s | 0.2 s        |
| Until the pins show                                | 2.6 to 4.4 s   | 2.0 to 2.7 s |
| Hidden pins, 861 pins against 639                  | 8.5 ms         | 0.6 ms       |
| The same, 8 times as many of both                  | 301 ms         | 2.5 ms       |
| Finding the lines of 3,000 / 12,000 ids            | 0.26 / 8.2 s   | 5 / 7 ms     |

A map with ten pins has a longest block of about 0.5 s too, so the pins no longer add one of their own. R-84's limit
of 5 MB for the first load is met. The atlas build of the campaign took 17 s before and 18 s after.

Every fourth pin on screen, pressed on its middle in Chrome: did another pin open, or none?

| View                     | Before   | After   |
| ------------------------ | -------- | ------- |
| Phone, zoomed out        | 35 of 42 | none    |
| Phone, two steps closer  | 3 of 6   | none    |
| Desktop, zoomed out      | 9 of 35  | 4 of 35 |
| Desktop, one step closer | 3 of 12  | 2 of 12 |

What is left on the desktop is marks that cover each other, see "Known limits".

## Checked

- Chrome, phone and desktop: names at six zoom steps, no two over each other (13 to 122 names on the phone, 54 to
  124 on the desktop); pins under a name open; Tab goes from pin to pin and shows each name, Enter opens it.
- Chrome, phone and desktop: ocean with the copies, zooming in brings the whole pictures, entering a map shows the
  copy first. The same with one world under fog with a slanted edge and a hole.
- The scans for fog, other campaigns and picture privacy on the store of that fogged world, and the last two on its
  site: clean.
- Tests (`src/test/build/small-map-copies.test.ts`): nothing under fog shows in the copy at any pixel; each campaign
  has only its own; a copy planted without fog, with colour under its fog, or missing is found by the scans.
- `src/test/build/lookups-find-the-same.test.ts`: both look-ups against the plain search, on random lists with broken
  entries. On the big world all 237 publish warnings and tips are the same as before.
- `src/test/canvas/frames-and-pictures.test.tsx`: the copy stays while the whole picture is being decoded.
- Chrome, phone, on the build with the newest `phase6-all`: entering a map and zooming in on the ocean never left a map
  blank. With the decoding made 2 seconds slower on purpose, the build before the fix was blank for 1.8 s, this one
  not at all.
- The new editor's "Preview as players", for a campaign of the invented world with one map under fog: all 16 safety
  checks passed, and the ocean showed both maps, the fogged one with its fog cut out.

## Provisional calls (for Isak's look)

1. The copy's longest side is 2,048 pixels (since 2026-12-31 a picture of 1,025 to 2,048 has one of 1,024), and it is a WebP with loss: it is only seen small, or for a moment.
2. A copy of a fogged map stays a PNG without loss. The scan allows no colour under fog, and loss would put some
   there. It is therefore heavier (2 MB against 37 KB here).
3. Only maps that lie on the ocean's level (no parent map) get a copy, and only when it is at most half as heavy.
4. A name marked "always" goes first, but gives way too when another "always" name is in its place.
5. A pin's area for a mouse went from 44 to 28 px. For a finger it is still 44.

## Known limits

- Marks closer together than about 14 px cover each other. With a mouse the one on top opens; zoom in, search or use
  Tab for the other. The card that shows on pointing can also lie over a neighbour, as before.
- Names give way to each other, not to the names of map frames and areas. None lay over a frame's name in the checks.
- No scan compares an open map's copy with its whole picture. The build makes one from the other.
- The copies are not on the map's own minimap; it uses the whole picture, which is loaded there anyway.
- No real phone, and memory use on a phone was not measured.

## Later: copies of smaller maps too (2026-12-31)

With the real world's six lands on one ocean the first view loaded all of them whole. A picture over 1,024 px now has a copy too
(`smallMapSide`), and while one zooms in the whole picture is asked for half a level sooner. Map bytes of the first view, one run
each: 10.7 MB before, 1.9 MB after, on a desktop and a phone alike. On a phone with 9 Mbit all lands showed after 3.4 s, not 11.5.

- Saved for offline from the ocean, lands one never opened are there as copies only. "Save the whole atlas" keeps all of it.
- While one zooms into a land, its neighbours in sight load whole too.
