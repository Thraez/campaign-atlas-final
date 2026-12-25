# R-60 The new editor's core (phase 4)

Status: done (merged 2026-12-25)
Blocked by: R-46, R-47, R-50, R-52, R-53 (one branch)
Size: L
Branch: `phase4-editor`
Model: Opus

Builds ADR-0005 and ADR-0006 at `/atlas/edit-next`, on `content-next/` only: the save routes, the
store, and the screens E0 to E5, E9, Place pin, Draw route and two-point align. The old editor is
untouched.

## Where things are

- `src/atlas/content/v2SourceSet.ts`: the v2 files as one set, checked by the build's own rules.
  The store and the write route both use it.
- `scripts/atlas/editor-routes/`: one module per route (source, notes, image, image-trash, write).
- `src/editor/model/`: commands, tree adapter, verdicts (the build's `resolveCampaign`), geometry.
- `src/editor/store.ts`: undo, autosave, conflicts, map images following undo.
- `src/editor/EditorPage.tsx`, `shell/`, `panels/`, `canvas/`: the screens.

## Provisional calls (for Isak's look)

1. The image trash keeps files 30 days; ADR-0005 emptied it when the editor opens, so a reload
   right after a delete would have lost an uncommitted map for good.
2. Corners keep a map's proportions unless Shift is held (ADR-0006 had it the other way round).
   Stretching is almost never wanted, and an ocean map can't be stretched.
3. A new map inside another starts with a frame in the middle of the view, then opens Align, with
   "Draw it anew" for drawing the rectangle. ADR-0006 drew it first.
4. E9 also sets whether a campaign has found a map. Without it a map marked "Players" still didn't
   show, with no way to fix that before E13. Fog is offered only where fog shapes exist.
5. The scale is asked as "how wide is the whole map", not units per pixel.
6. The dev server no longer watches `.atlas-campaigns/` and `dist-campaigns/`: on Windows a watched
   folder can't be renamed, so a v2 publish failed while the editor was open.

## Known limits

- Comments between keys in a `world.yaml` are lost on the first save (as in the old editor); the
  opening comment stays.
- Regions and sound areas are shown or counted, not edited (E6 and phase 6).

## Checked

Automated: `src/test/editor/editor-v2-routes.test.ts`, `editor-store.test.ts`,
`editor-rect.test.ts`. By hand in the browser (2026-12-23, Windows): add a map inside a map, move,
resize, turn and match it; place and drag a pin; draw a route; reload, all still there; undo; the
campaign view; delete, image in the trash; `atlas:publish:next` on the result, every scan passed.

After the review (2026-12-23), each with a test unless it says "by hand":

- A new image never takes the name of one in the trash, and a restore never prunes the trash, so
  undo always brings back the right picture.
- Every command runs the changed files' own rules too, so a bad pin label is refused instead of
  blocking all later saves.
- When the window is in front again the editor re-reads the notes and compares the files on disk
  (by hand too). "Keep mine" then writes our version of every file the chip named.
- Deleting a pin a route stops at keeps the line with a plain point there; the route becomes DM only
  and the editor says so (provisional: the pin may have been what hid it from players).
- `3,000` is three thousand; `2,5` is still two and a half.
- Ctrl+Z while drawing a route takes back the last point (by hand).
- Dropping a map on the map it is already in changes nothing.
