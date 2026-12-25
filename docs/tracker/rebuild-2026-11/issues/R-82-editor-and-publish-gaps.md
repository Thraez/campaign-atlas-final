# R-82 Editor and publish gaps: one way back, big files, areas in Find

Status: done (merged 2026-12-25)
Blocked by: R-73, R-77
Size: L
Branch: `phase6-gaps-editor`
Model: Opus

Closes `publish-host-25mb-late` of R-79, and writes the State of eight other entries there that were
fixed before.

## What was built

- **One way back.** "Saved" in the top bar opens Earlier versions; "Older saved copies" is gone. What only
  the copies could do, Earlier versions does now:
  - a version about every ten minutes, not every half hour;
  - when versions are thinned out, the last seven different texts of each file stay ("1 file is kept");
  - a text another program wrote is kept before a save replaces it;
  - "See what differs" shows the lines, also of a synced note, and copies the whole old text;
  - a map whose picture is gone for good comes back without one, and says so;
  - it opens over a drawing, and the points are still there after it.
- **Copies made before this change are taken over** into Earlier versions with their own times, the first time the
  list is opened or something is saved. The old folder goes only when all of it is kept.
- **Files too big to send are named before the build**: a map's picture or a sound over 25 MB, a picture in a
  note over 4 MB. By the editor's check, the player preview and `npm run atlas:publish`, with "Show in
  editor". Only what a campaign's players get counts. A picture that is only too big with fog baked in is
  found by the size check after the build, which now says so and names the map. That check also stops sounds
  over 25 MB in v2 stores.
- **A warning before a very big picture is kept**, in Add map, Pictures of a map and a note's pictures: its
  size, the wait on mobile data, the memory it takes on a phone, whether Publish will stop, and a size that
  works. It can always be used.
- **Areas in Find**, by their own name or their note's. Picking one opens the map with the area in view and
  selected.
- **`npm run atlas:publish` writes "Recently revealed"**, by the code of the editor's check. It says which
  file to commit, and puts it back when the publish fails.

## Where things are

- `scripts/atlas/editor-history/versions.ts`: parts, `takeInOldCopies`, `noteSaved`.
- `src/editor/history/`: `lines.ts`, `WhatDiffers.tsx`.
- `scripts/atlas/editor-publish/tooBig.ts`; `scripts/atlas/publishStart.ts`.
- `src/editor/model/bigPicture.ts`, `panels/BigPicture.tsx`; `src/editor/useGoTo.ts`.

## Provisional calls

1. Very big is over 40 million pixels, over 8192 pixels on a side, or over 10 MB. The wait is counted at
   10 Mbit a second. These numbers are estimates, not measured on phones.
2. A version that holds some files only knows the campaigns that surely existed then. What it can't know
   counts as something players would newly see.
3. When what is published can't be read, or this copy lacks changes from `main`, "Recently revealed" stays as
   it is. Before, the editor's check emptied it when the published version didn't build.
4. The gap list proposed a warning in the upload route. The picture is kept by then, so the page asks first.
5. An old link with `?panel=copies` opens Earlier versions.

6. A deleted campaign that comes back from a version of some files only sees nothing that version doesn't
   hold: no maps of a world that isn't in it, and no note unless both the note and its world are in it. The
   panel says so. The same goes for a note that couldn't be read when the version was kept.
7. While Earlier versions is open over a drawing, Undo and Redo work on the atlas and Enter doesn't finish the
   drawing. Under the help they still work on the drawing, as the help lists those keys.

## After the review

- A deleted campaign brought back from a version of some files only got every note and map that is open now.
- When thinning out versions stopped half way, the next run could delete the only copy of an old text.
- A big picture that only stands in a DM-only part of a note no longer stops Publish or Preview.
- Undo after bringing something back over a drawing took away a drawn point.

## Known limits

- `npm run atlas:publish` builds what is published once more when the content differs from `main`, and needs the
  network for that. Without it the list stays as it is.
- After a green `atlas:publish` on a branch with other content, `_atlas/revealed.json` is changed. So also after
  `npm run gate`, once the default config is v2.
- Stopping the command with Ctrl+C can leave the new list in the folder. The next publish works it out again.
- How big a fogged picture gets is known only after the build.
- The time the list of versions takes with a very big world isn't measured.
