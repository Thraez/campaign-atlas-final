# R-72 Notes in the new editor: secrets, one list, pictures, writing tools

Status: done (merged 2026-12-25)
Blocked by: R-63, R-66
Size: L
Branch: `phase6-ux-notes`
Model: Opus

What the old note editor could do and the new one couldn't: lines 1, 6, 7, 19 to 25 and 35 of
[R-70](R-70-retire-old-editor.md), at `/atlas/edit-next`. Also closes `notes-area-notes-unplaced` of
[R-79](R-79-acceptance-gaps.md).

## What was built

- **Secrets (line 1).** Under a note's text: text for one character, or behind a password. Add, change,
  remove, who opens it, the hint, the hidden text. Each card says why a secret isn't on the site yet. The
  preview shows what players get.
- **One list of notes (6, 7).** Kind, search, by name or newest first, "On a map", "No players see it", only
  notes on no map. A notice with "File as" for notes that don't say what they are.
- **Pictures (19 to 22).** `![[` or the picture button puts one in the text. "Pictures and their credits" in
  World settings lists them all: preview, size, what uses each, credit, delete to the trash, and all credits
  on or off.
- **Writing (23 to 25).** Common buttons in view, the rest under More: secrets, templates, callouts,
  highlight, footnote, code, task, table. Ctrl+B, Ctrl+I, Ctrl+K.
- **Sound (35).** Type a sound file's name or web address.

## Found and fixed on the way

- **No player could open a password secret.** Since `049a9cc5` the player build made each note's text before
  it locked the secrets, so it threw away the place of every secret. The box to type the password in was
  never on the site, in v1 or v2. The build now locks them first. The frozen v1 fixture's snapshot changed
  for this, and by that one line.
- `check-player-secrets` never searched for the hidden text itself. Now it does, and for the player keys.
- Warnings that name a secret's character no longer go into the report that ships.
- A DM-only part (`%%`) in a hidden text or hint is taken out. One that isn't closed drops the secret.
- The list after `[[` was under the text box and so off the screen. It now opens under the line being typed.
- A dated note in a world whose calendar has no months stopped the build.
- A note that belongs to an area was listed as having no place, in the map tree and after Sync.

From the review (2026-12-24), both real:

- On Windows a JPEG or WebP couldn't be deleted once its small preview had been shown: the image library kept
  the file open. The preview is now made from the file's bytes.
- Pressing Enter twice at the end of a hidden text rewrote all the note's properties and lost the comments in
  them. Now only the secrets' own lines change.

## Where things are

- `src/atlas/content/noteSecrets.ts`: reads a note's secrets and says why the build would leave one out. The
  editor and the publish check share it. `src/editor/model/secrets.ts` changes them.
- `src/editor/model/`: `noteList.ts`, `pictures.ts`, `noteInsert.ts`, `soundFile.ts`.
- `src/editor/panels/`: `NoteSecrets`, `NotesList`, `PicturesPanel`, `PictureChooser`, `NoteBody`.
- `scripts/atlas/editor-publish/secretWarnings.ts`: Publish names each secret that is left out.
- `scripts/atlas/editor-routes/image.ts`: small previews, and `ifUnused` for the trash.

## Provisional calls (for Isak's look)

1. A character without a key: the secret is left out, with a warning in the note and in Publish. The build
   doesn't stop.
2. A new secret gets an id such as `s-4f2a9c01`. Ids ship, so they never say who a secret is for.
3. The scan skips hidden lines under 24 letters, and passwords. A password is often the answer to a riddle, so
   players may read that word elsewhere.
4. A picture named only in a hidden text counts as used, so it can't be deleted. It is never the note's own
   picture, so it doesn't ship.
5. "On a map" means a pin, an area, or the note that tells a map's story. The gap list asked for pins and
   areas; the story note opens with its map, so asking the DM to place it made no sense.
6. "File as" changes the type and doesn't move the file.
7. By date, each world has its own turn: years of two worlds can't be compared.
8. What a template keeps for the DM is in a DM-only part.
9. A deleted picture's credit stays in `world.yaml`, so undo brings it back whole.
10. While a hidden text ends in blank lines, the texts of that note's secrets are written in quotes, on one line
    each. Without blank lines at the end they are plain lines again.
11. The picture list uses the limits of the publish check: 25 MB for a picture only maps use, 4 MB for all
    others. A map's picture that a note shows too counts as a note's, since the note ships its own copy.

## Merged with phase6-all (35ad8ee3, 2026-12-24)

No conflict in the text of any file. Read again where both sides had changed a file:

- `build-atlas.ts`: secrets are locked before the player projection (this branch), and a link to a hidden note
  only warns in v2 (R-79).
- `editor-publish/warnings.ts`: the secret warnings stay; hidden links now come from the build.
- `NotePanel.tsx`: the secrets, and the new words about hidden links.
- The picture list still called a map over 4 MB "too large", while R-79 lets a map be 25 MB. Fixed (call 11).

## Known limits

- Links and pictures don't work in hidden text: players see the brackets. The editor says so.
- The hidden text, the password and the character's name are plain in the note's own file. While the
  repository is public, anyone can read them there. The editor says so on such a note.
- A player can see that a note has a secret for some character, from the site's data, but not whose or what.
- Secrets in a note from the vault can only be read in the editor. Change them in Obsidian.

## Checked

Automated: `note-secrets-v2.test.ts` (a strict v2 build: every file of the campaign is searched for the hidden
text, keys, password and names; the scan stops on a planted leak), `editor-secrets.test.ts` (the editor and
the build agree on 16 kinds of secret), `editor-note-secrets.test.tsx`, `editor-note-insert.test.ts`,
`editor-notes-list.test.tsx`, `editor-pictures.test.tsx`, `editor-sound.test.tsx`.

In headless Chrome (2026-12-23), at 1400x850, and the note, its menu, secrets and pictures at 1024x768 too:
each tool above. In the players' preview a wrong password was refused, the right one opened the text, and the
character's key opened hers on the Secrets page and in the note.

Again on 2026-12-24, after the merge: a WebP and a 6.5 MB JPEG uploaded into a note, the size warning in the
list, both deleted after their previews had been shown, a note from the vault (its secret can be read, not
changed), and Publish's check to its end: every check passed, 44 of 44.
