# R-73 Sync, Publish and shortcuts: what the old editor could do

Status: in progress
Branch: `phase6-ux-sync`
Model: Opus
Source: R-70, section 1 lines 2, 26 to 34 and 36, and section 5 line 4; five entries of R-79.

Two parts. Part 1, Sync and notes, is done. Part 2, Publish, "Recently revealed" and the shortcuts, is
begun and not reviewed.

## Done / next

- [x] Line 2: `npm run atlas:sync` on v2 content
- [x] Lines 26, 27, 28: the skip list, type, who sees it and folder per note, "Tick all overwrites"
- [x] R-79: `notes-sync-lets-in-build-breakers`, `notes-synced-people-are-lore`,
      `notes-second-computer`, `notes-vault-picture-update`, `notes-synced-links-stop-publish`
- [ ] Lines 29, 30: the check report, tips and what passed (code is there, not reviewed)
- [ ] Line 31: "Recently revealed" per campaign (code is there, not reviewed)
- [ ] Lines 32, 33, 34, 36: Ctrl+Y, Ctrl+S, panel links, a link to the player pages, saved copies
- [ ] Section 5 line 4: a way to open the test world

## Part 1: what was built

- **The command.** `npm run atlas:sync` uses the Sync panel's own planner and writer
  (`scripts/atlas/syncV2Cli.ts`). `--dry-run` shows the plan. It writes only what the panel ticks by
  itself, stops on a note a person has to look at, and the editor can undo it.
- **Never read.** A list in the Sync panel of folders, files or patterns to skip. A picture in a skipped
  folder is not copied either, also when a note outside it shows that picture.
- **Per new note**: type, who sees it and folder. The type the DM chose stays when the vault note
  changes later.
- **Tick all overwrites** ticks the notes whose text here is replaced, but none that would change who
  sees the note.
- **Notes the build refuses** (an unclosed `%%`, a picture by file path, a tie players see to a note
  they don't get) are held with the reason and can't be ticked. Sync checks the same once more before it
  writes. A new note that is only wrong for players can be let in as DM only.
- **Type from the folder.** `03_Entities/NPCs` gives npc, `04_Factions` faction, `02_Regions` region. The
  closest folder counts, a tag or the note's own type comes first. When nothing says it, the list says
  that the note comes in as lore.
- **Links to hidden notes** are named on the line, before anything is written: players see "…" there. It
  finds what the build finds: titles, aliases, Obsidian file names and names of DM-only vault notes.
- **Redrawn pictures.** A picture changed in the vault under the same name lists its note as changed.
- **Another computer.** Each synced note carries what Sync remembers about it (`atlas.vault`,
  `src/atlas/import/vaultRecord.ts`), so renamed, deleted, unchanged and edited notes are known there
  too. Details: `docs/IMPORT_EXPORT.md`.

Also fixed: a long list in any editor panel made the whole page scroll.

## Provisional calls (for Isak's look)

1. The note's own record wins over this computer's sync map, except for the path when both know the same
   version: a rename in Obsidian that changes nothing else is kept only on this computer, so that it
   does not rewrite the atlas note. The other computer lists that rename once more.
2. A type changed both here and in the vault is held for the DM.
3. A picture that is gone from the vault changes nothing by itself. One that appears later does.
4. The links on a line are read as if every note that is ticked by itself came in.
5. The command always wants `--world`, also in an atlas with one world.
6. The skip list belongs to this computer, as the vault path does.

## Known limits

- The old file of a redrawn picture stays in the world's `images/` folder.
- A note deleted in the atlas but still in the vault comes back as new on another computer.
- Notes synced before this have no record until their next change. No real sync has run yet.
- The list of names of DM-only vault notes (`.local-atlas/vault-names.json`) is still per computer. On
  another one, Check in Sync makes it. Until then Publish warns, and doesn't stop.
- The command ignores the choices per note. Those are the panel's.

## Checked

- `sync-v2-notes.test.ts` (new: folders, refused notes, links, pictures, another computer, and a strict
  player build that holds none of the record), `sync-v2-cli.test.ts`, `editor-import-routes.test.ts`,
  `editor-import-panels.test.tsx`.
- In headless Chrome on the test world with an invented vault: skip list, Check, choices, Sync, a second
  sync without the sync map (redrawn picture, rename, deleted note), undo after a reload, overwrites.
- Not run on a real vault.
