# R-96 Last look before it goes live

Status: done (merged 2026-12-25)
Blocked by: nothing
Size: M
Branch: `phase6-last-look`
Model: Sonnet

The joined work of R-90 to R-95 looked at in headless Chrome, on the invented content of
`content-next/`, with screenshots: the player site of both campaigns (1366 by 768, a phone at 390 by
844, parts at 1920 by 1080) and the editor. What was small and clear is fixed. The rest is listed.

## Fixed

1. **"Preview as players" crashed the whole editor** when you were on a map, showed "Everything (DM)"
   and had more than one campaign. It now asks "Whose players?" (from R-93).
2. **"Move, resize or turn it" on a world map showed the other worlds, with no handles.** While a map
   is being placed it is not drawn, so the ocean's furthest zoom was worked out without it, and the
   view jumped past it. It now counts.
3. **The button that folds the side panel was half hidden** under the head of an open story.
4. **Three wordings for the same notes** ("with no pin", "with no place", "on no map"). They all say
   "on no map" now.
5. **"Public on GitHub" and "public on the internet"** both appeared. All say "on the internet".
6. **An atlas with no notes said "No note matches."** It says "No notes yet."
7. **On a very narrow window the editor's map buttons lay on top of the side panel.** They are cut off
   with the map now. The editor still does not fit a phone, see below.
8. **Dropping a world map nearer to the others could leave every map off screen** (from the review of
   fix 2). The ocean's furthest zoom rose and the view zoomed in on the old middle. Now, when the
   ocean's fit changes and the view is further out than the new furthest zoom, it shows all the maps
   again. The same goes for Done, Undo and anything else that changes the fit. Otherwise the view
   stays where it is.
9. **Safety checks were counted three ways.** The preview says "Every safety check passed", and the
   Publish report lists "Safety checks that passed". Only the progress bar still counts.
10. **Sync's "off for now" box read like a developer's note.** It now says the atlas has to be made
    private, and where the steps are.

## Left, most annoying first

1. **The editor does not fit a phone.** At 390 wide the task bar and the panel take the whole screen,
   so there is no map. Proposal: under about 700 wide, say that the editor needs a wider screen. A
   phone layout would need a design.
2. **A preview as players shows a crossed-out cloud and logs a warning**: the preview has no offline
   worker. Proposal: leave the offline button out of a preview build.
3. **A sound that follows an area is listed by its file name** ("reed-whisper.ogg") beside one with a
   name. Proposal: list it by the area's name.
4. **Messages pile up in the editor** as dark edges behind the newest one. Proposal: take a message
   away when the next one makes it out of date.

## Checked

Editor, 1366 by 768: ocean, a map, a map in a map, every task in the task bar, three pins placed and
undone one by one, eight pins left close together, five shown to one campaign at once, ticks cleared
when another campaign is chosen, Find with a note and a secret, a password secret, a route and an area
started, fog, sound, the picture list, placing a map, world settings, Earlier versions, a delete
question, Sync with a folder that is not there, preview, the Publish check (every check passed; the
commit button was not pressed), and a first start with an empty folder.

Player, on a full local publish of `content-next/`: ocean, world, a map in a map, a crowded map, fog
(Sandbox), a note, a password secret wrong and right, search, Browse, Timeline, Credits, Secrets, My
notes, Calm mode, offline copy, the update notice, offline with the server stopped, an unknown page, a
link to a note that is not there.

Tab showed a focus mark on every stop tried. A script found no text under 4.5 to 1 against its
background on seven player pages and eleven editor panels (text over map pictures not measured). With
reduced motion on, no animation was running on the ocean.

Not tried: applying a Sync, the commit button, a real phone, Safari, Firefox, a screen reader, a real
print dialog, installing as an app. At 1920 only the ocean, a story, Browse, Timeline and one editor
map were looked at. Note pictures were not uploaded and no map was added.

Changed tests: `publish-screens.test.tsx`, `editor-store.test.ts`, `editor-notes-list.test.tsx`,
`editor-import-panels.test.tsx`, `editor-map-panels.test.tsx`, `one-ocean-view.test.tsx`. Only the new and changed cases were run
by name (and `editor-import-panels.test.tsx` whole). Fixes 3 and 7 are layout, which jsdom has not:
they were seen in Chrome only (3) or not tested.

## Provisional calls

- "On no map" is the word, since a note on an area counts as placed although it has no pin.
- A map dropped further out does not move the view; the user can zoom out to the new fit.
- The editor on a phone is left for a design, not patched further.

Later the same day, by eye in a browser: moving a world map on the ocean from fully zoomed out
works and all maps stay on screen. Found and fixed: after Undo of a move the map went back but its
name stayed behind (`label-follows-map.leaflet.test.tsx`).
