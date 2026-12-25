# R-63 The note editor in the new editor (E8)

Status: done (merged 2026-12-25)
Blocked by: R-62 (stacked on its branch)
Size: L
Branch: `phase6-notes`
Model: Opus

`ux-flows.md` flow (f), screen E8, on `content-next/` at `/atlas/edit-next`. Notes become writable
(ADR-0005).

## What the DM can do

- Write note on the task bar, Write about this place on a map, a pin or an area, New note in Place
  pin and in the map tree. Any note opens from there too.
- Change a note's title, type, summary, text, other names, tags, picture and who sees it. The text
  has a preview, as the DM or as one campaign's players read it.
- Type `[[` to link a note, or to make one. Links that would stop publishing are named under the
  text; notes that link here are listed.
- Choose per campaign who sees a note, in the note and at its pin and area. A choice made for another
  value of the note's own setting is explained, with a button to use it again.
- Place the note, attach it to an area, say which maps a person belongs to.
- Delete a note: it moves to its world's `archive/`, its pins go with it, and undo brings all back.
- A note from the vault shows a banner and is read only; placing it, who sees it, its maps and its
  picture can still be set.

## Where things are

- `src/atlas/content/noteSource.ts`: where a note may be, what the editor lists of it, why the build
  would refuse it. Used by the editor and the server.
- `src/editor/model/noteText.ts`: changes one property or the text, the rest byte for byte.
- `src/editor/model/noteCommands.ts`: the `notes:` entries, deleting, new notes. `noteLinks.ts`:
  links and the preview.
- `src/editor/store.ts`: opened notes are kept as text beside the source set; an undo step holds both.
- `scripts/atlas/editor-routes/notes.ts`: `GET /__atlas/v2/note` and `/images`, and the note half of
  `POST /__atlas/v2/write`, so a note and its pin are saved together or not at all.
- `panels/NotePanel.tsx`, `NoteBody.tsx`, `NotePicture.tsx`, `NotesPanel.tsx`, `WhoSeesNote.tsx`,
  `PlaceNote.tsx`; `useNotes.ts` joins them to the store.

## Provisional calls (for Isak's look)

1. `world.yaml` gets a new optional key, `notes.<id>.picture`: a synced note's own file can't be
   written, so its picture needs another place. ADR-0003 has the addendum.
2. Typing is saved after a pause of one second. Leaving the box makes it one "Edit note" step.
3. A note the build would refuse (an open `%%`, a missing title) isn't saved until it is right. The
   chip says why, and everything else is still saved.
4. Changing a note's own setting here keeps its campaign choices up to date. Changed anywhere else,
   they go stale and hide the note, as ADR-0004 says.
5. Renaming keeps the note's id (written into the file if it wasn't there). Links to the old name are
   named, not rewritten, and the old name isn't added to Other names by itself: players would see it.
6. "Belongs to" offers the maps of the note's world, not other notes.
7. A new note goes in the folder that holds most notes of its kind in that world.
8. An area that loses its deleted note stays hidden from the campaigns that didn't get the note.
9. Undoing "Write note" keeps the text in the editor's trash for 30 days, not in `archive/`.
10. The derived-secrets scan takes the name of every archived note for a secret. So after deleting a
    note, an area, a map or a new note that players see under the same name stops publishing until
    the file is out of `archive/`. The question before deleting says so. The scan is unchanged.

## Checked

Automated, on the real routes over a copy of the test world: `editor-note-text.test.ts` (round
trips), `editor-v2-routes.test.ts` (refusals, hash conflicts, path escapes, archive),
`editor-note-store.test.ts` (typing, undo, conflicts, every note and campaign against the build's
resolver), `editor-note-links.test.ts` (links, previews), `editor-notes.test.tsx` (the page without its canvas), `campaign-note-images.test.ts` (the
picture in the build). Not looked at in a browser.
