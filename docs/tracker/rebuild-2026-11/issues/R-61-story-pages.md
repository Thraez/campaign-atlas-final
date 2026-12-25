# R-61 Story pages on v2 (phase 5)

Status: done (merged 2026-12-25)
Blocked by: R-60 (stacked: both change the test world and its counts)
Size: L
Branch: `phase5-story`
Model: Opus

Read a region, a person and a monument in a v2 campaign site, and follow their links.

## What it does

- **Inside** (`src/atlas/story/inside.ts`): a place's story lists its monuments (pictures), people,
  places, maps and anything else in it. Worked out in the browser from the atlas that already
  shipped, so it can't show what the campaign doesn't get. Something is inside by where it is (pin,
  region, child map, at any depth), by a relationship such as `lives_in`, or by `belongsTo` in
  `world.yaml`.
- **Hover card**: up to 3 monuments and 5 people. A region with no note shows them in its popup.
- **Region stories on the map**: a link to a region opens its map at the region, and "Show on map"
  works for it.
- **Note pictures** (`scripts/atlas/build/noteImages.ts`): v2 refused them until now. They ship per
  campaign under hashed names; see `docs/VISIBILITY_AND_PLAYER_SAFETY.md`.
- **Image credits** on v2 are keyed by the names that ship; before, none ever matched.
- Browse, Timeline, Credits and Landing carry the campaign's name. Browse filters by world; the
  Timeline shows one world at a time, each with its own calendar. A player's landing page no longer
  explains the build.
- New type `monument`; `location`, `place` and `landmark` count as places.

## Provisional calls (for Isak's look)

1. A note is a map's story when it has the map's id or exactly its name, in the same world.
2. A monument is a note of type `monument` with a picture. Without one it is listed as a place.
3. A shape is inside another when its middle is and it is no bigger.
4. An atlas with several dated worlds never mixes them in one timeline.
5. `belongsTo` ships as `inMapIds`, naming only maps the campaign gets, and never one where the
   note's own pin or region is hidden or under fog: that would say where it is.

## For phase 6

The migration must copy each note picture from `public/atlas/assets/images/` to its world's
`_atlas/images/`; notes themselves don't change (`noteImagePath` reads both ways of writing it).

## Checked

Automated: `src/test/story/`, `src/test/build/campaign-note-images.test.ts`, and "every link in a
note opens a note that ships" in `campaign-stores.test.ts`. By hand on the built sites (2026-12-23,
Windows): region, monument, map story, hover card, Browse, Credits, Landing; the region also at phone
size. `atlas:publish:next`: every scan clean. Not checked by hand: offline use (the test browser
doesn't allow service workers), a Timeline with two dated worlds, the popup of a region with no note.
