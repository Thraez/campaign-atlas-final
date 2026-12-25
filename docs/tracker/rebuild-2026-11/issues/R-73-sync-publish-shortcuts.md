# R-73 Sync, Publish and shortcuts: what the old editor could do

Status: done (merged 2026-12-25)
Branch: `phase6-ux-sync`
Model: Opus
Source: R-70, section 1 lines 2, 26 to 34 and 36, and section 5 line 4; thirteen entries of R-79.

Two parts, both done: part 1 is Sync and notes, part 2 is Publish, "Recently revealed", the keys, links
to a panel and saved copies.

## Done / next

- [x] Line 2: `npm run atlas:sync` on v2 content
- [x] Lines 26, 27, 28: the skip list, type, who sees it and folder per note, "Tick all overwrites"
- [x] R-79: `notes-sync-lets-in-build-breakers`, `notes-synced-people-are-lore`,
      `notes-second-computer`, `notes-vault-picture-update`, `notes-synced-links-stop-publish`
- [x] Lines 29, 30: the check report, tips and what passed
- [x] Line 31: "Recently revealed" per campaign
- [x] Lines 32, 33, 34, 36: Ctrl+Y, Ctrl+S, panel links, a link to the player pages, saved copies
- [x] Section 5 line 4: a way to open the test world
- [x] R-79: `publish-private-merge-text`, `publish-stale-checkout-gone`,
      `publish-no-show-for-unpinned-notes`, `publish-stripped-not-reported`,
      `publish-list-misses-world-settings`, `safety-hidden-pin-note-warning`,
      `fog-notes-still-readable`, `fog-last-published`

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

- **Who sees it stays the DM's choice** (after review). Each synced note also remembers who the vault said
  may see it. While the vault says the same, the choice made here is kept and new text comes in. When the
  vault asks for something else, also by a new tag that says what the folder said before, the note is held.

Also fixed: a long list in any editor panel made the whole page scroll.

## Part 2: what was built

- **Publish says what goes missing** (`scripts/atlas/editor-publish/leftOut.ts`), per campaign: what an
  area hidden from them takes along, a map whose parent map is hidden, a route with a hidden stop. Only
  things meant for those players are named.
- **Notes that stay readable** when their pins are in a hidden area or under fog are named in Publish,
  in Hide area and in Fog. A pin that players still see elsewhere takes the note off the list.
- **Settings are changes too**: campaign name, world name and credits, calendar, size and water of the
  ocean.
- **A copy that is behind `main`** says so first, and compares with the version it started from, so what
  only `main` has is no longer called "gone".
- **Private hosting** has its own texts: merging alone gives players nothing, so the screen names the
  second step, links to it and lists the campaign ids to fill in.
- **Show in editor** opens a note without a pin in the note panel.
- **The report** can be copied, saved as a file, and read again after a restart; tips and what passed
  are in it.
- **"Recently revealed"** comes from `_atlas/revealed.json`, written by the check. A campaign's site gets
  only the ids of notes it ships, and the isolation scan checks that.
- **Fog** says whether this map is published as it is here, and when the campaign last changed.
- **Keys**: Ctrl+Y, Ctrl+S (saves also what is still being typed), and `?` for the list, "Keys and help".
  That panel also links to the player pages, the timeline and the saved copies. While a line or shape is
  being drawn, help and copies open over it, and closing them goes back to it (after review).
- **Panel links**: `?panel=calendar&world=<id>`, also `copies`, `help`, `keys`, `pictures`, `world` and
  the tasks on the left. The timeline's calendar link uses it.
- **Older saved copies** (R-82 replaced them with Earlier versions), behind "Saved" in the top bar: the last few versions of each file, what differs,
  what players would see again and which pictures are gone. Bringing one back is one undo step.
- **`npm run dev:test-world`** opens the new editor on `content-next/`. The top bar then says "Test world".

## Provisional calls (for Isak's look)

1. The note's own record wins over this computer's sync map, except for the path when both know the same
   version: a rename in Obsidian that changes nothing else is kept only on this computer, so that it
   does not rewrite the atlas note. The other computer lists that rename once more.
2. A type changed both here and in the vault is held for the DM.
3. A picture that is gone from the vault changes nothing by itself. One that appears later does.
4. The links on a line are read as if every note that is ticked by itself came in.
5. The command always wants `--world`, also in an atlas with one world.
6. The skip list belongs to this computer, as the vault path does.
7. "Recently revealed" keeps its list when a publish shows nothing new, so a small correction doesn't
   empty it. A note hidden since then drops out. The first publish of a campaign names nothing.
8. A copy that is behind may still be published; Git merges it. The list of what is new is then left as
   it is, because two of them would not merge.
9. Copies: at most one per file every 10 minutes, 6 kept, in `.local-atlas/` on this computer. Text that
   another program wrote is always kept before the editor replaces it.
10. A synced note's copies can only be looked at: Sync owns its text.
11. R-66 dropped the shortcut list. It is back, because there are more keys now.
12. A link to a panel of a world opens the map tree when there are several worlds and it names none.
    Publish can't be opened by a link, since that starts a check.
13. Several notes under fog make one warning, not one each.
14. A note the DM set to DM only stays so when its text changes, also when the vault's tag is for players.
    Without this, the only way to take new text was to show the note.
15. New vault text of a note the DM set to Players comes in ticked, also with `atlas:sync --write`, though
    its vault folder is DM only. It was held each time before, and a test said so; that test is changed. A
    secret written into such a note without a tag or `%%` around it reaches players at the next publish.
16. A vault folder that holds none of the notes synced before (empty, wrong or not downloaded) neither
    makes the list of DM-only names nor takes names off it. Publish keeps warning.

## Known limits

- The old file of a redrawn picture stays in the world's `images/` folder.
- A note deleted in the atlas but still in the vault comes back as new on another computer.
- Notes synced before this have no record until their next change. No real sync has run yet. Without a
  record, a note players see and the vault keeps from them is held, as before.
- A vault folder of which only a part has downloaded counts as the vault, so its list can miss names.
- The list of names of DM-only vault notes (`.local-atlas/vault-names.json`) is still per computer. On
  another one, Check in Sync makes it. Until then Publish warns, and doesn't stop.
- The command ignores the choices per note. Those are the panel's.
- A deleted file's copies are kept but not listed; Undo or Git brings a file back.
- "Published" means `main` as this computer last fetched it. The date is that of the campaign's file, not
  of one map. With private hosting the editor can't see whether a site was sent.
- `npm run atlas:publish` doesn't write "Recently revealed"; only the editor's check does. (Done in R-82.)
- The links in "Keys and help" show the real atlas as last built here, also from the test world.

## Checked

- `sync-v2-notes.test.ts` (new: folders, refused notes, links, pictures, another computer, and a strict
  player build that holds none of the record), `sync-v2-cli.test.ts`, `editor-import-routes.test.ts`,
  `editor-import-panels.test.tsx`.
- In headless Chrome on the test world with an invented vault: skip list, Check, choices, Sync, a second
  sync without the sync map (redrawn picture, rename, deleted note), undo after a reload, overwrites.
- Part 2: `editor-copies.test.ts`, `editor-help-and-copies.test.tsx`, `editor-publish.test.ts`,
  `publish-screens.test.tsx`, `campaign-changes.test.ts`, `live-content-v2.test.ts`, `campaign-revealed.test.ts`.
- Part 2 in headless Chrome on the test world: a full check with public and with private hosting, warnings,
  tips, what passed, copy report, Show in editor, fog, Hide area, copies, keys, panel links, Preview with
  its recent list. "Commit and push" was not pressed; its tests use a throwaway repository.
- After the review: `editor-help-while-drawing.test.tsx`, and new cases in `sync-v2-notes.test.ts`,
  `editor-import-routes.test.ts`, `editor-help-and-copies.test.tsx` and `publish-screens.test.tsx`.
- Merged with `phase6-all` at `effab3a4` (scale and zoom), no conflicts. After that in headless Chrome: help
  and copies over a half-drawn area, a full Publish check, and Preview of one campaign.
- Merged with `phase6-all` at `ee5b6bf3` (the R-75 review), tests only, not looked at in a browser again. Both
  sides had changed the same places. What was kept:
  - Sync: R-75's way to tell notes with one text apart, then this ticket's look for redrawn pictures. What a
    note itself says about who sees it follows R-75 (capital letters, a wrong place), and that is what is
    remembered.
  - A note the build refuses had two hold reasons for the same thing. This ticket's stays, as it says more.
  - Skipped pictures: R-75's rule now also counts for the look for redrawn ones.
  - Publish: R-75's stricter checks on commits and on files changed and changed back; the second starts after
    "Recently revealed" is written. This ticket's texts and link for private hosting.
  - Changes for players: this ticket's list per world with its calendar and credits; R-75's comparing of secrets.
  - Hide area: R-75's rule for a campaign added meanwhile, with this ticket's list of notes that stay readable.
- Not run on a real vault. `npm run dev:test-world` itself was not started. The full gate was not run.
