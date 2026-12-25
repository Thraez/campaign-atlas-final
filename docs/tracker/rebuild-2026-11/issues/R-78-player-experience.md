# R-78 The player site: stories on a phone, search, Browse, Timeline, slow phones, offline

Status: done (merged 2026-12-25)
Blocked by: R-62, R-69
Size: L
Branch: `phase6-player`
Model: Opus

What a player meets, gone through on a phone first. Closes `story-search-stays-on-map`,
`story-search-no-maps`, `world-4`, `story-person-no-place`, `story-phone-sheet`, `story-phone-minimap` and
`story-show-on-map-unnamed` of [R-79](R-79-acceptance-gaps.md). `story-region-no-highlight` and
`story-region-without-note` were already fixed there; both were tried again here.

## What was built

- **Stories on a phone or tablet.** A story opens over the map, not instead of it. A tap on a pin shows a
  strip: picture, name, where, first line. Press it or drag it up for half and full height. The map behind
  stays in use, and the spot moves to where the sheet doesn't cover it. A tap on the map folds the story back
  to the strip. The handle is a button, so no drag is needed.
- **Search.** Finds near misses in names, words in the text, tags, dates and places, and says why something was
  found. Every result says where it is. Every map the player can open is a result too, at any depth. Before
  anything is typed: what was opened last, or the maps and some stories. A story picked here opens on its own
  map.
- **Where people are.** The same line ("Brindlecross, Oskmark") in the story, search, Browse, the strip and the
  handout: from the pin, else from where they live or belong, else from the map they are filed under. "Found
  in" in the story opens that map. With several spots, each button names its map.
- **Browse and Timeline.** One header with the menu on every page. Cards with a picture, the first line and the
  place. Filters in one row that scrolls on a phone. Browse also finds by place. The timeline goes by year,
  with the calendar's month names. "My notes" has a page of its own.
- **Slow phones.** The page starts to load the atlas before the app has started. The heading
  font no longer holds up the first picture, and story text uses a book face the device has.
- **Offline.** "Save the whole atlas" in the menu, for a table with no signal. It says what is saved, goes on when one
  file fails, and stops when the phone is full. Also "Install as an app".
- **Menu on phones.** The pin legend and the tools are in it. The minimap is gone from phones, on their side
  too. On a tablet the minimap, Wander and the scale bar step aside while a story lies over them.
- **Large text (200%).** Everything a player reads grows, small labels too. The path at the top folds earlier
  maps into "…" until the name of the map in view can be read. The scale bar stays clear of Wander.

## Found and fixed on the way

- File names with spaces were cut short when the atlas was saved for offline use.
- A `[[link]]` in a secret showed its brackets to players. It now reads as plain words.
- With large text (200%) a story ran out of its panel at the right.
- The "zoom in or tap" hint lay over "Done measuring", and was wrong while measuring.
- The white system scroll bars in search and under a story's pictures.
- Search showed the brackets of a `[[link]]` in the line under a result.
- Every letter typed in search drew all the results twice, and cleaned their text each time. With 700 entries on
  a phone four times slower than this computer a letter took a quarter of a second or more, the first one over
  half a second. Now it is about a tenth, the first a fifth. The letter comes first and the list follows; Enter
  always opens what was typed.
- With large text the Timeline ran off the screen at the right.
- "Browse" was cut to "Br…" in the header on a tablet. Browse and Timeline are in the menu there.
- A yellow line stood in the story strip after a drag: a focus ring, cut off.
- `world-yaml-conflict-recovers.test.tsx` ("closing the dialog mid-recovery") failed at times on a busy
  computer: it waited 50 ms for a file to be read again. It now presses Save until the review opens. This
  refused one commit here, and may be what refused the earlier one.
- "Save the whole atlas" could never finish when a story showed a picture with a bracket, an apostrophe, an "&" or a
  space in its file name. The names are now read from the page itself.
- The handout lost the credit of a picture that the story also shows. Such credits now stand under the story.

## Safety

- Search lists only maps in the shipped atlas that can be opened. A map under fog isn't shipped, so it can't be
  found. The tests search the built sandbox campaign for maps and people only the main campaign has.
- A pin, a home or a parent map that did not ship is never named, and nothing says that something is missing.

## Where things are

- `src/atlas/entity/StorySheet.tsx` and `storySheetSizes.ts` (heights and drags, no React).
- `src/atlas/search/`: `search.ts`, `mapEntries.ts`, `snippet.ts`, `SearchPalette.tsx`.
- `src/atlas/story/whereIs.ts`: where someone is, for every screen.
- `src/pwa.ts`: what is saved for offline use.

## Provisional calls (for Isak's look)

1. A map with a note is in search twice: the note's row opens the story, the map's row opens the map. The story
   comes first. The gap list asked to leave such maps out, but then "open any map" takes two steps.
2. A story picked in search stays on the map in view if it has a spot there, also when its home is elsewhere.
3. A pin or Wander opens the strip. Search and links open half height.
4. "Show on map" folds the story to the strip and doesn't close it.
5. An old (v1) site keeps its minimap and legend on phones: it has no phone menu for them.
6. The badge for an entry the players only heard of says "Rumored", with the longer words in its tooltip.
7. On a phone the share button opens the phone's own share list; elsewhere it copies the link.
8. "Save the whole atlas" took the place of "Save this map".
9. Wander is away while a story's strip is open on a phone or tablet. Close the strip to wander on.
10. A map's name in the path folds the maps before it only when it would be cut to a few letters.

## Known limits

- Tried in headless Chrome only: no real phone, no iPhone, no screen reader.
- With text at 200% on a phone a long name in the path still ends in "…" ("Brindl…"), and the top bar takes
  two or three rows.
- A phone on its side has room for the story or the map, not both: at half height a strip of map shows.
- The heading font still comes from Google. Until it is in, or without a connection, headings show in Georgia.
- Search of a story's whole text needs the search file; until it has loaded, names, tags and first lines are
  searched.
