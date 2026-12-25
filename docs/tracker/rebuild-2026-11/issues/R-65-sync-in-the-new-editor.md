# R-65 Sync and Paste notes in the new editor (E10)

Status: done (merged 2026-12-25)
Blocked by: R-62 (stacked on its branch)
Size: L
Branch: `phase6-sync`
Model: Opus

Phase 6, `ux-flows.md` flow (g), on `content-next/` at `/atlas/edit-next`. Two tasks: **Sync** (from
an Obsidian vault) and **Paste notes** (pasted text or dropped `.md` files).

## Where things are

- `src/atlas/sync/sync.ts`: the engine, shared with the old editor and the CLI. New: `gone` and
  `moves` in a plan, `planFiles`, `SyncWorld.v2`, `VaultPort.checkSyncMapWritable`.
- `src/atlas/import/v2Note.ts`: no pin in a v2 note, no picture its world doesn't have.
- `scripts/atlas/v2VaultPort.ts`: the engine's port on the v2 content root. It collects writes.
- `scripts/atlas/editor-routes/import.ts` (routes), `importPlan.ts` (the list, and the writes for the
  ticked lines), `importRuns.ts` (writing, undo and redo). Check and Sync both plan on the server,
  from the source files on disk, never from a DM build.
- `src/atlas/sync/importLine.ts`: what the screens and the routes say to each other.
- `src/editor/importApi.ts`, `panels/SyncPanel.tsx`, `PasteNotesPanel.tsx`, `ImportList.tsx`,
  `importWords.ts` (every sentence the DM reads); `store.ts` (`importNotes`, `undoImport`).

## How it behaves

- Check writes nothing. Each line has a fingerprint of the vault note, the atlas note and what was
  shown; Sync plans again and refuses the whole run if a ticked line changed since.
- `world.yaml` is never written.
- Everything a run writes (notes, pictures, sync map) goes in at once or not at all. The text before
  and after is kept in `.local-atlas/editor-imports/`, the last 20 runs. Undo is refused when a file or
  a sync-map entry it touches changed since, and when a note it would remove is on a map.
- R-01 stays. A vault sync is refused unless `atlas.config.json` and `atlas.next.config.json` both
  say `private`. While public, Check works, and Paste notes keeps the old import's rule: allowed, but
  never a note with Sync's marker or an id in the sync map, by an undo or a redo either.

## Found in the engine and fixed (old editor and CLI too)

1. A note that was made secret in the vault and also edited in the atlas was held as "edited here"
   only. Ticked, it wrote the vault's secret text under the atlas's `player`. The secrecy reason now
   wins and the edit is said beside it.
2. An atlas note with no written id got another id when a sync changed its title.
3. Two vault notes with one id could both be written, which breaks the build. Both are held; a
   commit with both is refused.
4. A note titled by its file name kept the old title after a rename in Obsidian.
5. A note renamed and edited at once, with its own `atlas.id`, lost the "edited here" check.
6. A note could copy a picture out of a folder Sync always skips, when no folders were picked.

R-49 item 3 is built as that ticket proposed: Sync asks first whether the sync map can be saved, and
writes nothing if not.

## Provisional calls (for Isak's look)

1. A note gone from the vault is listed unticked. Ticked, its file moves to `<world>/archive/`, which
   the build never reads. Nothing is deleted.
2. A note the atlas wrote itself is never replaced without a tick.
3. "Tick all" leaves held and gone notes alone.
4. R-49 item 3: the ticket's own proposal.
5. With no `import:` folders in `world.yaml`, a new note goes where the world already keeps notes of
   its type, else to its category's usual folder.
6. Paste notes takes files dropped on its panel, not anywhere in the window.
7. A pasted note that replaces an atlas note doesn't change its folder or let the DM pick who sees it
   there; the inspector does that. A pasted text that says itself it is DM only does hide the note.
8. At least one vault folder must be ticked. Notes at the top of the vault aren't read.

## Known limits

- The type is guessed from tags, not from the vault folder, as in the old editor: an untagged note is
  `lore`. The engine is given the bare file name. Changing that would change the types of notes
  already synced, so it needs its own call.
- A note archived here that comes back in the vault arrives as a new note, with the old copy still in
  the archive. The archive counts as secret for the name scans, so that name then trips them until
  the archived copy is removed.
- GIF pictures are left out: the v2 build refuses them.
- For cutover: the migration changes note files, so the first sync after it may hold many notes as
  "edited here". The guard reads `atlas.next.config.json` too, so it must keep existing or
  `v2SyncAllowed` must follow the config that replaces it.

## Checked

Automated only, with an invented vault: `editor-import-routes.test.ts` (routes on disk),
`editor-import-panels.test.tsx` (screens and store), `sync-r65.test.ts` (engine). Not seen in a
browser, and never run on a real vault.
