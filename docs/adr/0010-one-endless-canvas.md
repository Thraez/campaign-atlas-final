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
- **Every picture longer than 1024 px has a small copy**, also of a map inside another: 2048 px for one longer than that, else
  1024 (since 2026-12-31; before, only the largest had one). The whole one is asked for when the map is larger on screen than
  the copy, while one zooms in half a level sooner, and stays from then on.
- **The wheel is one movement** that runs on over handoffs. With reduced motion it goes in steps.
  A pinch ends as the fingers lift, so that the next one is heard.
- **While the map moves the waves rest**, and the page (address, menus) follows when the browser has time.
- The crossfade and the settling after a handoff (`HandoffCrossfade`, `MapZoomSettle`) are gone.
- The keyboard stops only at the maps directly inside the view. Those deeper down can be pressed, but are no tab stop.

## Decided while building part 2 (R-123, 2026-12-30)

- **A pin's rank is its `priority`,** which was there already: 7 and up is big, 4 to 6 medium, less small. Without one of its own
  it has its kind's, a step up when it leads to a map. The browser works that out, never the build: a pin made larger by a
  map this player doesn't have would give that map away.
- **When a pin shows**, by its own map's zoom, below the zoom at which a zoom out leaves that map: big 1.25 levels, medium 0.6,
  small 0.25, each over a quarter of a level. From there on all are whole. A pin under a map inside goes as that map's picture
  comes. A pin never hides for lack of room; only its name does.
- **Which names stand depends on the zoom alone.** A name keeps its size on screen and the ground is rigid, so two names stop
  overlapping at one zoom that can be worked out ahead (`names.ts`). Nothing flickers, a pan works nothing out, and both sides
  of a handoff have the same names. There is no search for a free spot beside a pin.
- **Pins and map names are elements of our own** (`PinLayer.tsx`), placed from the scene, of every map in sight. As Leaflet markers
  they were made again in every handoff. The old viewer and the editor keep Leaflet's.
- **Only the current map's pins are stops** for the Tab key and a screen reader. A pin of another map opens its story where one
  stands; only a pin that opens a map goes there.
- **At most 300 pins in the page**, the largest map on screen first, then by rank. They come a few at a time before they show.
  While the canvas moves only those on screen go along, and the others are back once it is still.
- **Areas, routes and the grid** are drawn for every map in sight, each keyed by its map and put in its place in the view, so
  a handoff moves paths and makes none. They come over the last level before the leave zoom and go as a map inside covers the screen.
  The order runs across maps: areas, outlines, routes.
- **What stands round the canvas waits.** Legend, minimap, scale bar and credits go over to the new map once it has
  been still for 0.2 seconds, in a short fade. The address, the breadcrumb and the panel don't wait.
- **The sign says "you can go in"**, so it goes before a map can be the current one, over the last bit before the leave zoom. The name goes later.
- **A map's large arrival name comes first**: map names that would lie under it step aside until it has gone.
- **No one gets lost at sea.** (With an ocean this changed on 2026-12-31, see the end.) After a drag or the arrow keys the canvas slides back until 80 px of the nearest map shows. Not in
  the editor, where a new map may go anywhere. Land in the corners, under the minimap and the buttons, does not count.
- **A pan can change the map too.** Once the canvas rests after one, and the current map no longer holds the middle of the screen,
  the rule of a zoom in picks the map that does. Over open sea the current map stays while it is in reach, then the one it lies in,
  then the ocean. A tenth of a screen past its edge comes first, so it can't go back and forth. Never in the editor, or for a link.

## Decided for towns (R-125, 2026-12-31)

- **One mark for a town with a pin.** A pin that opens a map and lies in that map's frame carries the map's name: the map draws none, the pin's name
  always stands and wins over others. Two such pins: the first one carries it. The browser works this out from what shipped, never the
  build. A pin outside the frame, or a pin this player doesn't have: the map shows its own name.
- **It is said once.** While the map's outline is in the page, that is the stop for the Tab key and a screen reader, and the pin is
  none. Without the outline the pin is.
- **The editor keeps both names**, as there the pin and the map are two things to pick.
- **A small map is entered as late as zoom 7.2** (`ENTER_MAX_ZOOM`), where one 10 px wide fills a screen 1440 px high; until now that was 4. A
  large parent lowers it, but never below 4: its own picture would be fading for its size before that of the map inside is whole. The scene,
  pins, names, handoff, limits and sound all read this from `enterZoom()`; none is told a limit of its own.

## Changed: the wide sea (R-125, 2026-12-31)

On the real ocean the lands lie more than a screen apart, and the slide back to the nearest map kept players from ever reaching the next.

- **The sea inside the ocean's rectangle is a place to be.** Nothing slides there. The canvas slides only once the middle of the screen has left
  that rectangle (or the box of the maps, where they reach past it), and only back to its edge. Without an ocean the 80 px rule stays.
- **Quick drags end at the edge too.** A drag's run-on stops there, softly, and is 1,000 px or so at most. The hand itself gets the middle of the
  screen no more than half a screen past the edge (without an ocean: 80 px past the 80 px rule), since the slide back waits for a rest that
  quick drags never give it. In the editor only the length of the run-on is limited.
- **A change of the screen's size keeps the place in the middle,** also at the outermost zoom, where the ocean was centred again before. Only the
  ocean's fit is fitted anew, as long as no one has moved it; the page moving it clear of the welcome card doesn't count, nor does a tap.
  During a drag the ground stays under the hand instead.
- **A zoom in over open sea goes on** to the sea's own depth, see below. Water shows at every level.
- **A link to a place on a map that is gone** opens the place where it is now, without the notice. A camera outside the ocean is dropped, and
  the default view opens.

## Decided by Isak: how close one can zoom in (2026-12-31, R-125)

In his words: "zooming in on empty water will just continue with the ocean. Until a certain level. I think maybe the infinite canvas only works
if there's something to zoom in on. Or if there's a deeper layer." So there is one rule for the whole canvas, `depthAt` in `zoomDepth.ts`. The
wheel, a pinch, the buttons, the keys, the canvas's own flights and the editor all go by it. The numbers below are first
choices, not his.

- **The spot decides:** what lies under the pointer or between the fingers, or else in the middle of the screen. Every layer has a depth of its
  own, and the deepest layer at the spot counts. A map in another carries the zoom on into it, again and again.
- **A map's own depth** is its `zoom.max`. Without one it is where its sharpest picture shows 4 screen px for each px of its own. On the real pictures
  4 looks drawn and 8 is a blur. A map without a picture ends at 4. No map ends before it fits the screen, or before a zoom in can land on it.
- The range -6 to 4 counts as none set: the old format gave it to every map, and no one chose it.
- `pxWidth` in `atlas.json` says how wide a picture is where that isn't its width on the map. The editor's atlas hasn't got it, and takes the two as equal.
- **The open sea is a layer too,** with one depth all over: the middle one (median) of the depths of the lands on it. So a coast and the water
  beside it end at about the same size.
- **Near counts.** Beside a map one can zoom in towards it until its edge is 40 px away, so a small town stays easy to reach. The stop is the
  same one, however large the steps are.
- **Nothing is thrown back.** After a drag from a deep spot to a shallow one the zoom stays; only closer is refused there. A link or a reload is a
  new arrival, and opens no closer than its spot goes.
- The wheel slows down to the end as to any other stop, and at the end the + button is grey.

## Decided while building the table window (R-123 part 5, 2026-12-31)

- **It shows a real player site.** Each version is a strict player build that passed every scan, as in the preview. No scan is ever
  skipped or its result remembered. The window's own page holds a cover and that site in a frame, on port 4290 of this computer.
- **What the server tells the window** is a version, a map or note id that this version holds, and a camera. A place players don't have is
  not sent, nor a reason: the table stays where it was, and only the DM's bar says why.
- **A card opened by a pin or an area needs that pin or area.** Players may have a note and not its pin. The editor says what was picked,
  the server looks for it in the version's own atlas, and the window hears neither.
  When it can't say (the pin was let go with its text still open), the card stays away if any pin or area of that note, on any map, is hidden from them.
  An open card closes when its note gets a hidden pin or area. A new or moved one that players get leaves it open (R-127).
- **A hide goes dark first.** After every change the server works out what the campaign gets now and compares it with what is on the
  table. Something less, and the table is dark before a build starts, and the old site is off its port. In doubt it is dark.
- **Another name is a hide too.** The table also goes dark when the words, shape or look of a map, area, route or pin change, or the title
  or kind of a note, or the name of the campaign. A slip of the pen costs a few dark seconds; a name that gave something away is gone. What is only added covers nothing.
- **A note's picture and a hidden part that was shown** go dark as well when they are taken back or changed.
- **Any other change to a note's text** leaves the table lit and closes the card. From then on the version that is up hands out no file
  that may hold text (410), so a page that asks again, a second window, or one that hadn't drawn that version yet, is dark until the next version is up. Added text counts too: marks
  round older text can come with it.
  A window whose connection broke off says which version it has drawn and keeps it: it has nothing to read again (R-127).
  If another version is up by then, it goes dark at once and until that one is drawn: the one it had may have gone for a hide.
- **On Hold a version waits only while it is the content.** Any change after it throws it away, so Show now never brings back what was
  just taken out. The content is compared once more right before a version goes up.
- **After a hide on Hold** the dark lifts by itself only if the new version adds nothing. Otherwise it waits for Show now.
- **A version that is the same is dropped.** Every change is built and scanned; when the site differs from the one that is up only in the time
  it was made, the one that is up stays and counts as made from the new content.
- **While the first version is made** the window says that the map is being made ready. Any later dark says nothing: it may be a hide.
- **Without ears it is dark.** If the content folder can't be watched, a change could go by unseen: dark until it can.
- **A hide is noticed after it is saved,** a moment later. So the DM guide says: Blank first when it matters.
- **Two dev servers.** The first has the port and the table; the second says the port is taken and leaves the other's files alone.
- **The sea of a canvas is kept between builds** like the blended pictures (ADR-0009), under a hash of all it is made from.
  All that is kept there also goes by a hash of the code that paints it and of `sharp`'s version (`paintedBy.ts`), so a fix never leaves an
  old picture in use. Past 500 MB the ones used longest ago go.
- **No lasting build process.** The plan's worker for faster builds was not made: keeping the seas took most of the time away.
