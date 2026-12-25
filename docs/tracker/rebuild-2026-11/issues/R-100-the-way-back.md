# R-100: The way back from schema v2

Status: done (merged 2026-12-25)
Branch: `phase6-way-back`
Depends on: R-67 (the switch), R-70 (the old editor's page)

## Why

If the new editor disappoints, the DM must be able to go back. It was tried on a copy on 2026-12-24:
both pull requests merged, ordinary edits made on v2, then back. It works, every edit was kept and
nothing hidden became visible. But `atlas:migrate-v2 --down` refused ordinary edits, twice.

The commands are in `docs/WORKFLOWS.md`, "Back to the old editor". Reverting alone, without `--down`, is
right only when nothing was edited since the switch.

## What was built

1. **Picture in a text.** The search text and the excerpt held the picture's file name, and v2 ships
   another name than v1. Both now leave `![[pictures]]` out (`withoutPictures`, `src/atlas/search/search.ts`).
   Players also no longer see file names in search results.
2. **Link to something hidden.** Taken out of the copy with "…" in its place and a warning that names note
   and link, by what the v2 build itself knows is hidden. The search for hidden names still refuses, and
   now says which note has the name.
3. **Hidden note with a pin for players.** No refusal: v1 hides that pin with its note, as v2 does. A
   warning names the pin and says that hiding it makes the warning go away.
4. **Choices for a note (`notes:`).** Goes back: hidden from players (the note becomes `dm`; also when
   the choice is out of date), and a picture chosen there. Can't, and is listed: the maps it belongs to.
5. **Picture only in the world's folder.** Copied to `public/` when the check has passed, without its
   metadata, never over a file. A picture chosen in the new editor gets the path v1 reads.
6. **Names of pictures.** v2 ships a hash, v1 the file name. The check refuses a picture players see whose
   name holds the name of something hidden (`vampire_lord.webp`), and lists every other name they will see.
7. **An area, a route or a tie that leads to a note you hid.** Still refuses, and now names it and the note.
   A link to something hidden in the name of a map, pin, area or route is named too.

Code: `scripts/atlas/migrate/` (`migrateV2.ts`, `checkMigration.ts`). Tests: `migrateDown.test.ts`.
Each guard was taken out once to see its test fail.

## Provisional calls (for Isak's look)

1. A picture only the DM sees is not copied to `public/`, but listed. It stays in the world's `_atlas/`
   folder; copy it by hand if you want it in the old editor.
2. The credit of a file players don't see is left out and listed: v1 ships every credit with its file name.
3. The words under a picture (`![[pier.png|The pier]]`) are no longer found by search either. Pictures
   written the Markdown way already worked like that.
4. A sound that is only in the world's folder still refuses, and says where to copy it.
5. A pin that opens a map was listed as accepted, but the check would have refused it. It now passes
   with the warning.
6. A hidden note shown inside another (`![[Note]]`) refuses and names both.
7. Pictures keep their names, so that the notes still match the vault. A name that says too much in
   other words (`duke-is-the-murderer.webp`) is only listed: read that list before you go on.

## Known limits

- Dropped with a warning: a hidden pin on a visible note, a pin's link to a map, a map's own zoom.
- A pin with another value than its note ("rumor" on a "player" note) refuses and says what to set.
- More than one campaign, or a map inside a map, refuses.
- Properties of a note that is changed are written again, so comments in them are lost in the copy. The
  notes in `../v2-content` keep them.
- `--down` without `--out` doesn't look at picture names: only the check with `--out` does.
- Not tried again: the two reverts in git (tried on 2026-12-24, before this work). Not tried: a browser,
  saving in either editor, a full publish, a second campaign, new fog, areas or routes.
